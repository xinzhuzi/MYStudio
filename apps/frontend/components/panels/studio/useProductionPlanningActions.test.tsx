// @vitest-environment jsdom

// livefire9/10 吞异常防线测试:画布节点动作经 index.tsx `void` 派发,async 链上
// 未捕获异常会被无声吞掉。handleProductionNodeAction 的整体 try/catch 必须把
// handleDirectorPlan / handleStoryboardTable 链上任何 throw 现形为:
//   1) toast.error,文案含 action.id 与错误 message;
//   2) console.error 指纹([handleProductionNodeAction] <actionId> <error>);
//   3) diagnostics logEvent「productionNodeAction.failed」(App 日志留痕,补上
//      装机「console 无人订阅、toast 一闪即逝」的取证盲区);
// 且不得向上抛——void 派发下上抛=无人接收=静默死亡。

import { act, cleanup, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aiManager } from "@/lib/ai/ai-manager";
import * as scriptPrecheckModule from "@/lib/studio/script-precheck";
import { readSourceMemoryActionContext } from "@/lib/studio/source-memory";
import { consumeComfyBridgeActions } from "@/lib/comfyui/comfy/comfy-bridge-action-consumer";
import { scriptPlanSourceFingerprint } from "./workflow-helpers";
import { narrativeDraftFingerprint, narrativeSourceFingerprint, type NarrativeFidelityMetadata } from "@/lib/studio/daojie-narrative-fidelity";
import type { AgentWorkData } from "@/types/studio";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { collectDerivedAssetGenerationTasks, useProductionPlanningActions } from "./useProductionPlanningActions";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

// 源记忆读取走桥,jsdom 无桥——打桩为恒成功,让用例聚焦吞异常防线本身。
vi.mock("@/lib/studio/source-memory", () => ({
  readSourceMemoryActionContext: vi.fn(async () => ({ success: true, context: "" })),
}));

// 批2/批3 RED(10-13-audit4-downstream):装配/门禁用例要观察 textStream 收到的
// 装配输出并控制成败。既有吞异常防线用例在 startAgentRun 注入点即抛,永远走不到
// textStream,文件级 mock 对其零影响。
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: { textStream: vi.fn() },
}));

const initialProjectState = useProjectStore.getState();
const initialStudioState = useStudioStore.getState();
const initialCharacterLibraryState = useCharacterLibraryStore.getState();

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  let sequence = 0;
  const subtle = globalThis.crypto?.subtle;
  vi.stubGlobal("crypto", {
    subtle,
    randomUUID: vi.fn(() => `test-uuid-${++sequence}`),
  });
  (window as unknown as { electronAPI?: unknown }).electronAPI = {
    textCompletion: vi.fn(),
  };
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  useStudioStore.setState({
    ...initialStudioState,
    novelChapters: [{
      id: "chapter-002",
      index: 2,
      title: "第二章",
      importedAt: 1,
    }],
    agentWorkData: [{
      id: "work-draft-002",
      key: "scriptDraft",
      episodeId: "chapter-002",
      data: "第二章剧本正文",
      createdAt: 1,
      updatedAt: 1,
    }],
    // D4 门禁(GREEN 起):规划/分镜动作先过「本章资产已提取」,注入点用例的
    // store 夹具须含本章提取批次,否则在 startAgentRun 之前即被拦下。
    entityExtractions: [{
      id: "ext-002",
      episodeId: "chapter-002",
      characters: [{ characterId: "c-002", name: "第二章角色", aliases: [] }],
      scenes: [],
      props: [],
    }],
    // 分镜表链在 run 落库前需先命中导演规划(缺 plan 会提前 toast 返回,走不到注入点)
    scriptPlans: [{
      id: "plan-002",
      episodeId: "chapter-002",
      theme: "主题",
      visualStyle: "视觉风格",
      narrativeRhythm: "叙事节奏",
      sceneIntents: [],
      soundDirection: "声音方向",
      transitions: "转场",
      derivedAssetPlan: [],
    }],
    // 注入点:startAgentRun 在两个 handler 自身 try 之外,此处 throw 会沿 await
    // 链传到 handleProductionNodeAction 的整体 catch。
    startAgentRun: vi.fn(() => {
      throw new Error("startAgentRun 模拟失败");
    }),
  });
});

afterEach(() => {
  cleanup();
  consoleError.mockRestore();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
  delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
  useProjectStore.setState(initialProjectState, true);
  useStudioStore.setState(initialStudioState, true);
  useCharacterLibraryStore.setState(initialCharacterLibraryState, true);
});

function renderPlanningActions(overrides: {
  saveScriptPlan?: ReturnType<typeof useStudioStore.getState>["saveScriptPlan"];
  saveAgentWorkData?: ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"];
} = {}) {
  return renderHook(() => useProductionPlanningActions({
    activeProjectId: "project-1",
    manualCatalog: {},
    productionEpisodeId: "chapter-002",
    handleStageChange: vi.fn(),
    saveAgentWorkData: (overrides.saveAgentWorkData ?? vi.fn()) as unknown as ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"],
    saveScriptPlan: (overrides.saveScriptPlan ?? vi.fn()) as unknown as ReturnType<typeof useStudioStore.getState>["saveScriptPlan"],
    saveSeriesBible: vi.fn() as unknown as ReturnType<typeof useStudioStore.getState>["saveSeriesBible"],
  }));
}

/** 批2/批3 用例:startAgentRun 正常返 runId,finish/fail 收尾为桩(既有用例不受影响,各自注入 throw)。 */
function stubAgentRunLifecycle() {
  useStudioStore.setState({
    startAgentRun: vi.fn(() => "run-test") as unknown as ReturnType<typeof useStudioStore.getState>["startAgentRun"],
    finishAgentRun: vi.fn() as unknown as ReturnType<typeof useStudioStore.getState>["finishAgentRun"],
    failAgentRun: vi.fn() as unknown as ReturnType<typeof useStudioStore.getState>["failAgentRun"],
  });
}

function capturedMessageText() {
  return vi
    .mocked(aiManager.textStream)
    .mock.calls.flatMap((call) => call[0].messages.map((message) => message.content))
    .join("\n");
}

function collectFailedDiagnostics(write: ReturnType<typeof vi.fn>) {
  return write.mock.calls
    .map(([entry]) => entry as { message?: string; context?: { actionId?: string } })
    .filter((entry) => entry.message === "productionNodeAction.failed");
}

describe("useProductionPlanningActions.handleProductionNodeAction 吞异常防线", () => {
  it("generate-director-plan 链 throw:toast 含 action.id+错误 message,console.error 指纹,diagnostics 落盘,且不上抛", async () => {
    const diagnostics = vi.fn();
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write: diagnostics };
    const { result } = renderPlanningActions();

    await act(async () => {
      // 防线若上抛,此 await 直接 reject,用例即红
      await result.current.handleProductionNodeAction({
        id: "generate-director-plan",
        targetStage: "scriptPlan",
      });
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/环节动作失败\(generate-director-plan\):.*startAgentRun 模拟失败/),
    );
    expect(consoleError).toHaveBeenCalledWith(
      "[handleProductionNodeAction]",
      "generate-director-plan",
      expect.objectContaining({ message: "startAgentRun 模拟失败" }),
    );
    const failed = collectFailedDiagnostics(diagnostics);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.context?.actionId).toBe("generate-director-plan");
  });

  it("generate-storyboard-table 链 throw:同款防线(toast+console.error+diagnostics,不上抛)", async () => {
    const diagnostics = vi.fn();
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write: diagnostics };
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-storyboard-table",
        targetStage: "storyboardTable",
      });
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/环节动作失败\(generate-storyboard-table\):.*startAgentRun 模拟失败/),
    );
    expect(consoleError).toHaveBeenCalledWith(
      "[handleProductionNodeAction]",
      "generate-storyboard-table",
      expect.objectContaining({ message: "startAgentRun 模拟失败" }),
    );
    const failed = collectFailedDiagnostics(diagnostics);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.context?.actionId).toBe("generate-storyboard-table");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 批2(D3/D4/D6)+批3(D2/D5/D7,裁定④⑤)+两条 rider 的 RED 用例
// (10-13-audit4-downstream,design §2/§3 定稿)。D6 纯函数用例在 workflow-helpers.test.ts,
// D5 纯函数/条目指纹用例在 chapter-pipeline-stale.test.ts 与 storyboard-table.test.ts。
// 本组只锁 handler 级可观察行为:门禁/软提示/装配输出/落库指纹。
// ─────────────────────────────────────────────────────────────────────────────

// D2 落库链夹具:可通过 auditDirectorPlanStructure 全门的完整 ①-⑦ 规划
// (与 director-plan.test.ts「T5」同源,⑥ 决策行为 N-M 复合写法——D1 已认)。
const AUDITABLE_PLAN_OUTPUT = [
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
  "- Sc 1-1 → Sc 1-2：风格词=水墨晕染；氛围词=战斗",
  "",
  "## ⑦ 衍生资产预划清单",
  "| 资产名 | 衍生状态 | 原因/出现段落 |",
  "|---|---|---|",
  "| 独孤剑尘 | 灰衫入镇态 | Sc1-Sc4 连续出镜 |",
  "</scriptPlan>",
].join("\n");

function planForChapter(overrides: { scriptFingerprint?: string } = {}) {
  return {
    id: "plan-002",
    episodeId: "chapter-002",
    theme: "主题",
    visualStyle: "视觉风格",
    narrativeRhythm: "叙事节奏",
    sceneIntents: [],
    soundDirection: "声音方向",
    transitions: "转场",
    derivedAssetPlan: [],
    ...(overrides.scriptFingerprint === undefined ? {} : { scriptFingerprint: overrides.scriptFingerprint }),
  };
}

describe("批2 D4 · 导演规划门禁补「本章资产已提取」", () => {
  it("D4: 本章无提取 → 门禁拦(提示先提取),不再放行调用模型", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({ entityExtractions: [] });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleDirectorPlan("chapter-002", "");
    });

    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/资产提取/));
    expect(aiManager.textStream).not.toHaveBeenCalled();
  });
});

describe("批2 D3 · 分镜表资产清单不再跨章回退", () => {
  it("D3: 第 2 章无提取、第 1 章有 → 不取第 1 章资产且提示先提取(现实现回退必红)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      entityExtractions: [
        {
          id: "ext-001",
          episodeId: "chapter-001",
          characters: [{ characterId: "c-1", name: "第一章角色", aliases: [] }],
          scenes: [],
          props: [],
        },
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/资产提取/));
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(capturedMessageText()).not.toContain("第一章角色");
  });
});

describe("批2 D4 · 派生资产匹配不到不再静默丢", () => {
  it("D4: resolver 匹配不到的计划条目 → 结果上报 unmatched 计数与明细(现实现 continue 静默,必红)", () => {
    useCharacterLibraryStore.setState({
      characters: [
        {
          id: "char-1",
          name: "断臂散修",
          description: "",
          visualTraits: "",
          projectId: "project-1",
          views: [],
          variations: [{ id: "var-1", name: "雨夜湿衣", visualPrompt: "" }],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      folders: [],
      currentFolderId: null,
      selectedCharacterId: null,
    });
    const resolver = (name: string) =>
      name === "断臂散修" ? { kind: "character" as const, id: "char-1", name } : null;

    // RED 期断言收窄:unmatched 为批2 GREEN 将新增的返回字段(design §2 D4
    // 「计数+汇总提示」),现返回类型尚无该键——不收窄则 tsc 先红,盖过行为红因。
    const result = collectDerivedAssetGenerationTasks(
      [
        { parentAssetId: "幽灵资产", state: "雨夜湿衣", reason: "库中已删,匹配不到" },
        { parentAssetId: "断臂散修", state: "雨夜湿衣", reason: "可解析" },
      ],
      resolver,
      "visual-manual-x",
      "project-1",
      "chapter-002",
    ) as {
      characterVariationTasks: unknown[];
      storeTasks: unknown[];
      total: number;
      unmatched?: Array<{ parentAssetId: string; state: string }>;
    };

    expect(result.characterVariationTasks).toHaveLength(1);
    expect(result.unmatched).toEqual([{ parentAssetId: "幽灵资产", state: "雨夜湿衣" }]);
  });
});

describe("批3 D2 · 分镜表门禁:规划指纹过期=软提示可继续(裁定④⑤)", () => {
  it("D2: 改剧本后旧规划出分镜表 → toast「剧本已更新」软提示,流程可继续(不硬拦)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      scriptPlans: [
        planForChapter({ scriptFingerprint: scriptPlanSourceFingerprint("chapter-002", "旧版剧本正文") }),
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/剧本已更新/));
    expect(aiManager.textStream).toHaveBeenCalled();
  });

  it("D2 兼容锁: 旧规划无指纹 → 不提示,分镜表照常出(回落现行为)", async () => {
    stubAgentRunLifecycle();
    // beforeEach 的 plan-002 无 scriptFingerprint
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).not.toHaveBeenCalledWith(expect.stringMatching(/剧本已更新/));
    expect(aiManager.textStream).toHaveBeenCalled();
    // S7 载荷缓解(10-14 livefire17):分镜表流式整体预算单独 1200s(ch002 定谳:
    // 期望总时长 690-1215s,600s 档=人为墙;1200s=判定性预算非充分预算)
    expect(vi.mocked(aiManager.textStream).mock.calls[0]?.[0]?.timeoutMs).toBe(1_200_000);
  });

  it("D2: 导演规划落库带来源剧本指纹 sourceScript(条目 id+updatedAt,裁定⑤)", async () => {
    stubAgentRunLifecycle();
    const saveScriptPlan = vi.fn() as unknown as ReturnType<typeof useStudioStore.getState>["saveScriptPlan"];
    const saveAgentWorkData = vi.fn(() => "work-plan-1") as unknown as ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"];
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: true, text: AUDITABLE_PLAN_OUTPUT });
    const { result } = renderPlanningActions({ saveScriptPlan, saveAgentWorkData });

    await act(async () => {
      await result.current.handleDirectorPlan("chapter-002", "");
    });

    expect(saveScriptPlan).toHaveBeenCalled();
    const savedPlan = vi.mocked(saveScriptPlan).mock.calls[0]?.[0] as {
      scriptFingerprint?: string;
      sourceScript?: { entryId: string; updatedAt: number };
    };
    // beforeEach 草稿条目 = { id: "work-draft-002", updatedAt: 1 }
    expect(savedPlan.sourceScript).toEqual({ entryId: "work-draft-002", updatedAt: 1 });
  });
});

describe("批3 D7 · 下游入口未审/审不过=软警示可继续(裁定④)", () => {
  it("D7: 分镜表入口对未审剧本软警示但可继续(不强制审核通过)", async () => {
    stubAgentRunLifecycle();
    // plan 指纹置为现势,隔离 D2 过期提示;无 scriptDraftReview 条目=未审
    useStudioStore.setState({
      scriptPlans: [
        planForChapter({ scriptFingerprint: scriptPlanSourceFingerprint("chapter-002", "第二章剧本正文") }),
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/未审|审核/));
    expect(aiManager.textStream).toHaveBeenCalled();
  });

  it("D7: 审不过(新版审核含未修复问题)→ 软警示可继续", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      scriptPlans: [
        planForChapter({ scriptFingerprint: scriptPlanSourceFingerprint("chapter-002", "第二章剧本正文") }),
      ],
      agentWorkData: [
        {
          id: "work-draft-002",
          key: "scriptDraft",
          episodeId: "chapter-002",
          data: "第二章剧本正文",
          createdAt: 100,
          updatedAt: 100,
        },
        {
          id: "work-review-002",
          key: "scriptDraftReview",
          episodeId: "chapter-002",
          data: "🔴 结线断链：第 3 场与第 4 场因果断裂，需重写。",
          createdAt: 200,
          updatedAt: 200,
        },
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/未审|审核/));
    expect(aiManager.textStream).toHaveBeenCalled();
  });
});

describe("riderB · 规划/分镜代理上下文注入目标画幅(platformSpec,G36 全链 16:9)", () => {
  it("riderB: 导演规划装配输出含画幅行(RED:现装配链无 platformSpec 注入)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, platformSpec: "16:9" },
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleDirectorPlan("chapter-002", "");
    });

    expect(capturedMessageText()).toContain("目标画幅：16:9");
  });

  it("riderB: 分镜表装配输出含画幅行(RED:现装配链无 platformSpec 注入)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, platformSpec: "16:9" },
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(capturedMessageText()).toContain("目标画幅：16:9");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// C 批(10-14-audit4-residuals):R12 D2 门读 sourceScript + R13 无资产硬拦锁
// ─────────────────────────────────────────────────────────────────────────────

describe("R12 · D2 门禁读 sourceScript(裁定⑤),正文哈希只作旧数据回落", () => {
  it("D2: plan 带 sourceScript 指向旧条目 → 即便正文哈希同势也过期提示(现实现只比哈希,必红)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      scriptPlans: [
        {
          ...planForChapter(),
          // 哈希与现势正文一致(单独比哈希判「新」),但 sourceScript 指向已不在的旧条目
          scriptFingerprint: scriptPlanSourceFingerprint("chapter-002", "第二章剧本正文"),
          sourceScript: { entryId: "work-draft-old", updatedAt: 1 },
        },
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/剧本已更新/));
    expect(aiManager.textStream).toHaveBeenCalled();
  });

  it("D2: sourceScript 与现势草稿一致 → 即便哈希字段过期也不提示(sourceScript 为准,现实现必红)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({
      scriptPlans: [
        {
          ...planForChapter(),
          // 哈希是旧正文(单独比哈希判「过期」),但 sourceScript 与 beforeEach 草稿逐位一致
          scriptFingerprint: scriptPlanSourceFingerprint("chapter-002", "旧版剧本正文"),
          sourceScript: { entryId: "work-draft-002", updatedAt: 1 },
        },
      ],
    });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: false, error: "capture-stop" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.warning).not.toHaveBeenCalledWith(expect.stringMatching(/剧本已更新/));
    expect(aiManager.textStream).toHaveBeenCalled();
  });
});

describe("R13(Q4) · 无资产=硬拦锁(裁定 Q4「按裁定不改」,防回退)", () => {
  it("导演规划与分镜表两入口本章无提取 → toast.error 硬拦且不调模型(现状直绿,突变验证防回退)", async () => {
    stubAgentRunLifecycle();
    useStudioStore.setState({ entityExtractions: [] });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: true, text: "不应到达模型" });
    const { result } = renderPlanningActions();

    await act(async () => {
      await result.current.handleDirectorPlan("chapter-002", "");
    });
    await act(async () => {
      await result.current.handleStoryboardTable("chapter-002", "");
    });

    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/本章无资产提取结果/));
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(aiManager.textStream).not.toHaveBeenCalled();
  });
});

/** 双向信封(生产必带协议)里的一条有据证据:指向被审稿第 outputQuoteIndex 行与本章原文第 0 行。 */
const cited = (outputQuoteIndex: number, reason: string) => ({ outputQuoteIndex, sourceQuoteIndex: 0, sourceKind: "chapter", supported: true, reason });
/** 码头雨落分镜的审核通过信封:表格行是被审稿第 3 行,含现场动作,整行按 physical_fact 归类。 */
const STORYBOARD_AUDIT_PASS = JSON.stringify({
  protocolVersion: "bidirectional-v1", stage: "storyboard", passed: true,
  checks: { facts: true, chronology: true, dialogue: true, stageBoundary: true, visibleCharacters: true },
  classifications: [{ outputQuoteIndex: 3, kind: "physical_fact" }],
  evidence: {
    facts: [cited(3, "只呈现码头雨落，不补夜间或风声")],
    chronology: [cited(3, "起止均为原文雨落，无新事件或时序变动")],
    dialogue: [cited(3, "原文无台词，画面未新增台词或OS")],
    stageBoundary: [cited(3, "分镜阶段选择景别和运镜，非原文现场新增事实")],
    visibleCharacters: [cited(3, "画面只拍码头雨落，无可见人物，出镜语义一致")],
  },
  findings: [],
  sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: 5, category: "scenery", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [3], reason: "只呈现码头雨落" }] }],
});

// 「道劫规划写回前语义审核」与「保真门」两组共用:原文只有救人一句,不能沿用上面包含客栈、断剑、颜色和声源的结构夹具。
const RESCUE_SOURCE = "独孤剑尘救下杂役。";
const RESCUE_PLAN_OUTPUT = [
  "<scriptPlan>",
  "# 救人片段导演规划",
  "## ① 主题立意与叙事核心",
  "本章事实：独孤剑尘救下杂役。主题设计聚焦救人与被救的关系，让观众理解这件事即可。原文没有交代危机起因、救人手法、地点与后续，规划将这些信息保持未定，不补宗门压迫、袭击者或旧案。情感表达以克制为方向，不以新增行为解释人物动机，不把设计中的感受当作人物已经表现出的事实。",
  "## ② 视觉风格与画面基调",
  "视觉建议：构图保持克制，空间细节待原文补充。画面围绕已有救人事件组织，避免用新增道具、地点、服饰或灵气颜色制造信息。可以给人物关系留出视觉重心，但不指定精确距离和高度，不预先设计具体救援姿势。这些都是场景级设计选择，不代表原文提供了环境或身体细节，也不要求分镜必须沿用某种机位。",
  "## ③ 叙事结构与节奏规划",
  "叙事仅承接救人事实，不另设前因、问答、追逐和离开动作。节奏设计服务观众对独孤剑尘与杂役关系的理解，不将同一次救人拆为多轮发生，不以悬念名义补一个新的危险，也不以收束需要改变救人后的状态。本章只有这项事件，不能根据常见故事结构擅自制造起承转合或宣称下一场已经发生。",
  "## ④ 分场景情绪与画面意图",
  "### Sc 1-1 救人片段（时地未定）",
  "- **情绪目标**：设计上希望观众关注施救者与被救者的关系；人物是否惊慌、感激、隐藏身份均无原文依据，保持开放，不强制表演出额外情绪动作。情绪设计不能变为人物的新增内心独白，也不能把观众的推测写成实际动机。",
  "- **氛围方向**：克制地承接救人事件，紧迫程度与环境信息保持未定；不以环境声或旁观群像代替原文没有提供的背景。",
  "- **镜头意图**：以场景级关系组织可读性，不分配镜号或逐句落镜；只建议保持事件清楚，具体景别与运镜留给分镜阶段，不借镜头设计添加现场动作。",
  "- **空间叙事**：原文只给两个人物及救人关系，没有给地形、方向、精确距离或位置变化。规划不指定半寸、一丈等量值，不添加第三人，不将未说明的动作拆成独立事件；以已有关系作为后续空间设计的约束。",
  "- **连续性锚点**：独孤剑尘为施救者，杂役为被救者；保留身份关系，不推导服饰、装备或受伤状态。",
  "## ⑤ 声音方向",
  "无台词设计，未添加OS。原文没有现场声源，声音方向保持未指定，不补脚步、碰撞、呼吸或术法嗡鸣，也不将救人动作自动配成物理响声。后续若提出非现场配乐，应标为可选设计并单独核验，不能作为本章事实依据。",
  "## ⑥ 转场与视觉连续性",
  "本片段只有救人事件，不设计跨场因果或后续去向，不添加转身、离场和新危机。连续性保持独孤剑尘救下杂役的身份关系，场景交接只传递已有信息，时地、道具和环境均保持未定；不为了形成钩子改写原文结束状态。",
  "- Sc 1-1 → Sc 1-1：风格词=无转场；氛围词=克制",
  "上行仅表示同一场景内保持连续，不新增第二场或再次发生救人。",
  "</scriptPlan>",
].join("\n");
const RESCUE_REJECTED_OUTPUT = RESCUE_PLAN_OUTPUT.replace("本章事实：独孤剑尘救下杂役。", "本章事实：独孤剑尘救下杂役。救人距离精确为半寸。");
// 双向信封(生产必带协议):证据按引文目录索引写,另带分类表与原文去向表;索引见 RESCUE_PLAN_OUTPUT 各行。
const rescueReviewResponse = (passed = true) => JSON.stringify({
  protocolVersion: "bidirectional-v1", stage: "planning", passed,
  checks: { facts: passed, chronology: true, dialogue: true, stageBoundary: true, visibleCharacters: true },
  classifications: [{ outputQuoteIndex: 3, kind: "physical_fact" }, { outputQuoteIndex: 5, kind: "creative_intent" }, { outputQuoteIndex: 7, kind: "physical_fact" }, { outputQuoteIndex: 14, kind: "identity" }, { outputQuoteIndex: 16, kind: "physical_fact" }],
  evidence: {
    facts: [cited(3, "保留原文救人事件"), ...(passed ? [] : [{ outputQuoteIndex: 3, sourceQuoteIndex: null, sourceKind: "chapter", supported: false, reason: "原文无精确距离" }])],
    chronology: [cited(7, "本章只有救人事实，规划未补前后事件")],
    dialogue: [cited(16, "原文无台词，规划没有新增原话或OS")],
    stageBoundary: [cited(5, "场景级设计建议，无镜号和新增事实")],
    visibleCharacters: [cited(14, "本章两个人物身份关系相符，无新增人物")],
  },
  findings: passed ? [] : [{ dimension: "facts", outputQuoteIndex: 3, sourceQuoteIndex: null, reason: "原文无精确距离" }],
  sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: 9, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [3], reason: "保留原文救人事件" }] }],
});

describe("道劫规划写回前语义审核", () => {
  beforeEach(() => {
    vi.mocked(aiManager.textStream).mockReset();
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    useStudioStore.setState({ workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" }, novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText: RESCUE_SOURCE, importedAt: 1 }], agentWorkData: [{ id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002", data: RESCUE_SOURCE, createdAt: 1, updatedAt: 1 }] });
  });
  it.each(["{}", rescueReviewResponse(false)])("拒绝稿不覆盖规划及原有分镜: %s", async (text) => {
    const save = vi.fn<(...args: unknown[]) => string>(() => "work"); const planSave = vi.fn();
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: RESCUE_REJECTED_OUTPUT }).mockResolvedValueOnce({ success: true, text });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(planSave).not.toHaveBeenCalled();
    expect(save.mock.calls.some(([key]) => key === "directorPlan")).toBe(false);
    expect(save).toHaveBeenCalledWith("supervisionReport", expect.stringContaining(RESCUE_REJECTED_OUTPUT), "chapter-002", expect.anything());
    const report = save.mock.calls.find(([key]) => key === "supervisionReport")?.[1] as string;
    expect(report.split("\n\n")[1]).toContain(text === "{}" ? "审核协议无效" : "原文无精确距离");
  });
  it("完整审核通过才保存规划", async () => {
    const planSave = vi.fn();
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: RESCUE_PLAN_OUTPUT }).mockResolvedValueOnce({ success: true, text: rescueReviewResponse() });
    const { result } = renderPlanningActions({ saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(planSave).toHaveBeenCalled();
  });
  it.each(["project", "source", "draft", "plan"])("审核期间%s变化禁止迟到写回", async (change) => {
    const save = vi.fn(); const planSave = vi.fn();
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: RESCUE_PLAN_OUTPUT }).mockImplementationOnce(async () => {
      if (change === "project") useProjectStore.setState({ activeProjectId: "project-2" });
      if (change === "source") useStudioStore.setState({ novelChapters: [] });
      if (change === "draft") useStudioStore.setState({ agentWorkData: [] });
      if (change === "plan") useStudioStore.setState({ scriptPlans: [] });
      return { success: true, text: rescueReviewResponse() };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(planSave).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled();
  });
});

describe("道劫分镜写回审核", () => {
  const board = (seconds: number) => [
    "<storyboardTable>",
    "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    `| 1 | 码头雨落 | 码头 | [码头] | ${seconds} | 近景 | 静止 | 雨落 | 未设 | 未设 | 未设 | 无台词 | 未指定 | [scene-dock] | ${JSON.stringify({ sceneViewpointId: "dock", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨落", actionOut: "雨落" })} |`,
    "</storyboardTable>",
  ].join("\n");
  const sourceText = "码头雨落。";
  const pass = STORYBOARD_AUDIT_PASS;
  beforeEach(() => {
    vi.mocked(aiManager.textStream).mockReset(); stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    useStudioStore.setState({ workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" }, novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText, importedAt: 1 }], agentWorkData: [{ id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002", data: sourceText, createdAt: 1, updatedAt: 1 }], scriptPlans: [{ ...planForChapter(), theme: "码头雨落", visualStyle: "未设", narrativeRhythm: "雨落持续", soundDirection: "未指定", transitions: "无跨场转场" }] });
  });
  it("有效结构但审核无效不替换分镜", async () => {
    const replace = vi.fn(); const save = vi.fn(); useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board(12) }).mockResolvedValueOnce({ success: true, text: "{}" });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2); expect(replace).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith("supervisionReport", expect.stringContaining(board(12)), "chapter-002", expect.anything());
  });
  it("实际201秒只提醒不拦:机读门记黄线、照常联网审核,审核通过就写回(1225:195 秒是最佳时长、弱限制)", async () => {
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-1"); useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: board(201) })
      .mockResolvedValueOnce({ success: true, text: pass });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2); expect(replace).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("201秒"));
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("超过最佳时长 195 秒"));
    // 时长提醒只弹这一条:后面的语义审核回执也带 durationWarning,不重复弹(评审建议 5)。
    // 另一条是「本章剧本尚未通过审核」的提醒,与时长无关、改前就有,所以只数带「超过最佳时长」的
    expect(vi.mocked(toast.warning).mock.calls.filter(([text]) => String(text).includes("超过最佳时长"))).toHaveLength(1);
    expect(save).toHaveBeenCalledWith("supervisionReport", expect.stringContaining("分镜机读检查黄线落档"), "chapter-002", expect.anything());
  });
  it("审核通过才落库和转换，审核期间再次点击不增加调用", async () => {
    const replace = vi.fn(); const save = vi.fn(() => "board-1"); useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    let resolveReview!: (value: { success: boolean; text: string }) => void;
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board(12) }).mockImplementationOnce(() => new Promise((resolve) => { resolveReview = resolve; }));
    const { result } = renderPlanningActions({ saveAgentWorkData: save }); let pending!: Promise<void>;
    await act(async () => { pending = result.current.handleStoryboardTable("chapter-002"); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(replace).not.toHaveBeenCalled();
    await act(async () => { await result.current.handleDirectorPlan("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    await act(async () => { resolveReview({ success: true, text: pass }); await pending; });
    expect(replace).toHaveBeenCalledTimes(1); expect(save).toHaveBeenCalledWith("storyboardTable", board(12), "chapter-002", expect.anything());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// W0 主门·分镜机读检查门(10-29 script-rootcure-clearance design §3.2 五例)。
// 机读门位于 LLM 审核门之前:RED 短路省一次审核调用;strict/通用分别按 195/180 帽;
// YELLOW/pending 落档不阻断;通用模式机读 RED 首次获得 supervisionReport 落档。
// ─────────────────────────────────────────────────────────────────────────────

describe("W0 分镜机读检查门(主门写回位)", () => {
  const SEMANTICS = JSON.stringify({ sceneViewpointId: "dock", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨落", actionOut: "雨落" });
  const boardRows = (rows: Array<{ seconds: number; lines?: string; speechMode?: "spoken" | "none" }>) => {
    const explicitMode = rows.some((row) => row.speechMode !== undefined);
    return [
    "<storyboardTable>",
    `| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |${explicitMode ? " speechMode |" : ""}`,
    `| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |${explicitMode ? " --- |" : ""}`,
    ...rows.map((row, offset) => `| ${offset + 1} | 码头雨落 | 码头 | [码头] | ${row.seconds} | 近景 | 静止 | 雨落 | 未设 | 未设 | 未设 | ${row.lines ?? "无台词"} | 未指定 | [scene-dock] | ${SEMANTICS} |${explicitMode ? ` ${row.speechMode ?? "—"} |` : ""}`),
    "</storyboardTable>",
    ].join("\n");
  };
  const sourceText = "码头雨落。甲：走吧。";
  const scriptText = [
    "## 剧情梗概",
    "1 码头 夜/外 ·约30秒",
    "甲：走吧。",
    "乙：快跑。",
    "丙：别回头。",
    "## 改编追踪",
  ].join("\n");
  const pass = STORYBOARD_AUDIT_PASS;

  /** strict 落位:Daojie 手册+原文非空;草稿/提取/规划按 beforeEach 同式补本章夹具。 */
  function setupStrictMode(scriptDraftData: string) {
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText, importedAt: 1 }],
      agentWorkData: [{ id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002", data: scriptDraftData, createdAt: 1, updatedAt: 1 }],
      entityExtractions: [{
        id: "ext-002",
        episodeId: "chapter-002",
        characters: [{ characterId: "c-jia", name: "甲", aliases: [] }],
        scenes: [],
        props: [],
      }],
    });
  }

  it("例1 超帽表只提醒:strict Σ>195 → 机读门记黄线落档含帽值、照常联网审核,审核通过就写回(1225:弱限制)", async () => {
    setupStrictMode("码头夜雨，二人同行，无对白格式正文。");
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-w0");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    // 20 镜 ×10s=200s>195;无台词+草稿无语音行 → 机读门里只有时长帽这一项
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: boardRows(Array.from({ length: 20 }, () => ({ seconds: 10 }))) })
      .mockResolvedValueOnce({ success: true, text: pass });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save.mock.calls.some(([key]) => key === "storyboardTable")).toBe(true);
    const reportCalls = save.mock.calls.filter(([key]) => key === "supervisionReport");
    expect(reportCalls.length).toBeGreaterThan(0);
    const reportText = reportCalls.map(([, data]) => String(data)).join("\n");
    expect(reportText).toContain("分镜机读检查黄线落档");
    expect(reportText).toContain("200秒 超最佳时长 195秒");
    expect(replace).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("200秒"));
  });

  it("例2 勾销缺句被拒:表缺一句剧本台词 → supervisionReport 含缺句原文", async () => {
    setupStrictMode(scriptText);
    const replace = vi.fn(); const save = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    // 剧本 3 句语音行,表只覆盖 甲/乙 两句;Σ=10s 帽内,RED 只来自勾销账
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: boardRows([{ seconds: 5, lines: "甲：走吧。" }, { seconds: 5, lines: "乙：快跑。" }]) });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(save.mock.calls.some(([key]) => key === "storyboardTable")).toBe(false);
    const reportText = save.mock.calls.filter(([key]) => key === "supervisionReport").map(([, data]) => String(data)).join("\n");
    expect(reportText).toContain("别回头");
    expect(replace).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("已保留上一有效版本"));
  });

  it("例3 通用模式同样被拦:非 Daojie 手册 Σ>180 → 不写回+机读拒绝落档(新分支首证)", async () => {
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Other_manual" },
      novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText, importedAt: 1 }],
      agentWorkData: [{ id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002", data: "通用模式无对白格式正文。", createdAt: 1, updatedAt: 1 }],
    });
    const replace = vi.fn(); const save = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: boardRows([{ seconds: 181 }]) });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(save.mock.calls.some(([key]) => key === "storyboardTable")).toBe(false);
    const reportCalls = save.mock.calls.filter(([key]) => key === "supervisionReport");
    expect(reportCalls.length).toBeGreaterThan(0);
    const reportText = reportCalls.map(([, data]) => String(data)).join("\n");
    expect(reportText).toContain("# 分镜机读检查拒绝写回");
    expect(reportText).toContain("180");
    expect(replace).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("已保留上一有效版本"));
  });

  it("例4 正常表放行:全绿表 → 写回+LLM 审核门照常被调(不被门短路)+黄线/pending 落档不阻断", async () => {
    setupStrictMode([
      "## 剧情梗概",
      "1 码头 夜/外 ·约30秒",
      "甲：走吧。",
      "## 改编追踪",
    ].join("\n"));
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-w0");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: boardRows([{ seconds: 10, lines: "甲：走吧。" }]) })
      .mockResolvedValueOnce({ success: true, text: pass });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    // 机读门通过后 strict 照跑 LLM 审核:第二次 textStream=审核,未被短路
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledWith("storyboardTable", boardRows([{ seconds: 10, lines: "甲：走吧。" }]), "chapter-002", expect.anything());
    expect(replace).toHaveBeenCalledTimes(1);
    // 口径B 写回时点结构性缺失=pending → 黄线落档(不阻断、不置 reportSaved)
    const precheckReports = save.mock.calls
      .filter(([key, data]) => key === "supervisionReport" && String(data).includes("分镜机读检查黄线落档"));
    expect(precheckReports.length).toBe(1);
    expect(toast.success).toHaveBeenCalled();
  });

  it("explicit none reaches W0 and the replacement items through the existing sixteenth column", async () => {
    setupStrictMode("## 剧情梗概\n1 码头 夜/外 ·约30秒\n甲：走吧。\n## 改编追踪");
    const replace = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    const precheckSpy = vi.spyOn(scriptPrecheckModule, "runScriptPrecheck");
    try {
      vi.mocked(aiManager.textStream)
        .mockResolvedValueOnce({ success: true, text: boardRows([
          { seconds: 10, lines: "甲：走吧。" }, { seconds: 12, lines: "无有词声", speechMode: "none" },
        ]) })
        .mockResolvedValueOnce({ success: true, text: pass });
      const { result } = renderPlanningActions();
      await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
      expect(precheckSpy).toHaveBeenCalledTimes(1);
      expect(precheckSpy.mock.calls[0]?.[0].rows[1]).toEqual({ index: 2, duration: 12, lines: "无有词声", speechMode: "none" });
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace.mock.calls[0]?.[1][1]).toMatchObject({ speechMode: "none", durationTarget: 12, lines: "无有词声" });
    } finally {
      precheckSpy.mockRestore();
    }
  });

  it("explicit none retains the missing rejection before LLM review; a strict over-cap none row only lands yellow", async () => {
    setupStrictMode(scriptText);
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-none");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    // 表缺「丙：别回头。」一句 → 勾销账 RED,联网审核前拦下
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: boardRows([{ seconds: 12, lines: "无有词声", speechMode: "none" }]) });
    const missing = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await missing.result.current.handleStoryboardTable("chapter-002"); });
    expect(replace).not.toHaveBeenCalled();
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(save.mock.calls.filter(([key]) => key === "supervisionReport").map(([, data]) => String(data)).join("\n")).toContain("别回头");
    // 196 秒的无台词镜:自 1225 起 strict 的时长帽只记黄线(弱限制),审核通过照常写回
    setupStrictMode("码头雨落，无对白格式正文。");
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: boardRows([{ seconds: 196, lines: "无有词声", speechMode: "none" }]) })
      .mockResolvedValueOnce({ success: true, text: pass });
    const errorsBefore = vi.mocked(toast.error).mock.calls.length;
    const over = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await over.result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(3);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.error).mock.calls.length).toBe(errorsBefore);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("196秒"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 九宫格站位词表机检(任务 12-24-storyboard-position-vocabulary-report,只报不拦)。
// 成片编译的轴线机检只认九宫格 9 个词,而词表要到那一步才查——第一章带角色的 10 镜站位全是
// 描述句,图和视频做完、点制作才被挡 6 项。这里把核对前移到分镜表生成:新表解析后当场报,
// 表照常保存;存量表与读路径零变化。
// ─────────────────────────────────────────────────────────────────────────────

describe("九宫格站位词表机检(生成分镜表时,只报不拦)", () => {
  const semantic = (position: string) => JSON.stringify({
    sceneViewpointId: "dock", personFree: false,
    visibleCharacters: [{ name: "甲", position, orientation: "正面", actionIn: "入画", actionOut: "出画" }],
    visibleProps: [], actionIn: "雨落", actionOut: "雨落",
  });
  const board = (position: string, lines = "甲：走吧。", seconds = 10) => [
    "<storyboardTable>",
    "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    `| 1 | 码头雨落 | 码头 | [码头, 甲] | ${seconds} | 近景 | 静止 | 雨落 | 未设 | 未设 | 未设 | ${lines} | 未指定 | [scene-dock, c-jia] | ${semantic(position)} |`,
    "</storyboardTable>",
  ].join("\n");
  /** 两档同一套本章夹具:道劫档草稿带「甲:走吧。」一行语音,通用档草稿无语音行(表写无台词)。 */
  function setupMode(manualId: "Daojie_xianxia" | "Other_manual") {
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    const strict = manualId === "Daojie_xianxia";
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: manualId },
      novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText: "码头雨落。甲：走吧。", importedAt: 1 }],
      agentWorkData: [{
        id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002",
        data: strict ? "## 剧情梗概\n1 码头 夜/外 ·约30秒\n甲：走吧。\n## 改编追踪" : "通用模式无对白格式正文。",
        createdAt: 1, updatedAt: 1,
      }],
      entityExtractions: [{ id: "ext-002", episodeId: "chapter-002", characters: [{ characterId: "c-jia", name: "甲", aliases: [] }], scenes: [], props: [] }],
    });
  }
  const notes = (save: ReturnType<typeof vi.fn>) => save.mock.calls
    .filter(([key, data]) => key === "supervisionReport" && String(data).includes("九宫格站位"))
    .map(([, data]) => String(data));
  const successToasts = () => vi.mocked(toast.success).mock.calls.map(([text]) => String(text));

  it("通用模式:站位在词表外 → 表照常保存,完成提示报镜号,单独落一条审核记录", async () => {
    setupMode("Other_manual");
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-1");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board("左上格", "无台词") });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("storyboardTable", board("左上格", "无台词"), "chapter-002", expect.anything());
    expect(replace).toHaveBeenCalledTimes(1);
    expect(successToasts().some((text) => text.includes("1 镜站位不在九宫格") && text.includes("#1"))).toBe(true);
    expect(notes(save)).toHaveLength(1);
    expect(notes(save)[0]).toContain("镜 1 甲「左上格」");
    // 记录标题与「分镜机读检查黄线落档」(四项机读检查)分开,人读不会当成同一件事
    expect(notes(save)[0]!.startsWith("# 分镜机读检查提示（不拦写回）")).toBe(true);
  });

  it("道劫档:提示并进审核报告正文,不另起一条,也不被整份被审产出压到最底", async () => {
    setupMode("Daojie_xianxia");
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-1");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: board("左上格") })
      .mockResolvedValueOnce({ success: true, text: STORYBOARD_AUDIT_PASS });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(successToasts().some((text) => text.includes("1 镜站位不在九宫格") && text.includes("#1"))).toBe(true);
    expect(notes(save)).toHaveLength(1);
    expect(notes(save)[0]!.startsWith("# 道劫storyboard写回审核")).toBe(true);
    expect(notes(save)[0]).toContain("镜 1 甲「左上格」");
    expect(notes(save)[0]!.indexOf("九宫格站位提示")).toBeLessThan(notes(save)[0]!.indexOf("## 审核原始响应"));
    expect(notes(save)[0]!.indexOf("## 审核原始响应")).toBeLessThan(notes(save)[0]!.indexOf("## 被审产出"));
  });

  it("道劫档审核没过:提示仍随拒绝写回的审核报告落档", async () => {
    setupMode("Daojie_xianxia");
    const replace = vi.fn(); const save = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: board("左上格") })
      .mockResolvedValueOnce({ success: true, text: "{}" });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(replace).not.toHaveBeenCalled();
    expect(notes(save)).toHaveLength(1);
    expect(notes(save)[0]).toContain("镜 1 甲「左上格」");
  });

  it("道劫档被机读门拒掉(勾销缺句,没走到审核):拒绝写回的记录里也带着站位提示(排在被审产出之前)", async () => {
    // 1225 起 strict 的时长帽只记黄线、不再拒写;这里改用仍然会拒的勾销缺句(表没承接草稿里的「甲：走吧。」)
    setupMode("Daojie_xianxia");
    const replace = vi.fn(); const save = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board("左上格", "无台词", 12) });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(notes(save)).toHaveLength(1);
    expect(notes(save)[0]!.startsWith("# 道劫storyboard拒绝写回")).toBe(true);
    expect(notes(save)[0]).toContain("镜 1 甲「左上格」");
    expect(notes(save)[0]!.indexOf("九宫格站位提示")).toBeLessThan(notes(save)[0]!.indexOf("## 被审产出"));
    expect(vi.mocked(toast.error).mock.calls.some(([text]) => String(text).includes("已保留上一有效版本") && String(text).includes("1 镜站位不在九宫格"))).toBe(true);
  });

  it("站位全部合规:完成提示与审核记录和改前逐字相同", async () => {
    setupMode("Other_manual");
    const replace = vi.fn(); const save = vi.fn<(...args: unknown[]) => string>(() => "board-1");
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board("左前", "无台词") });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(successToasts()).toEqual(["分镜表完成：1 条分镜"]);
    expect(notes(save)).toHaveLength(0);
  });

  it("通用模式被机读门拒掉(超帽):拒绝记录里也带着站位提示,不让人白花一次生成才知道", async () => {
    setupMode("Other_manual");
    const replace = vi.fn(); const save = vi.fn();
    useStudioStore.setState({ replaceStoryboardsForEpisode: replace });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board("左上格", "无台词", 181) });
    const { result } = renderPlanningActions({ saveAgentWorkData: save });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(save.mock.calls.some(([key]) => key === "storyboardTable")).toBe(false);
    expect(notes(save)).toHaveLength(1);
    expect(notes(save)[0]!.startsWith("# 分镜机读检查拒绝写回")).toBe(true);
    expect(notes(save)[0]).toContain("镜 1 甲「左上格」");
    expect(notes(save)[0]!.indexOf("九宫格站位提示")).toBeLessThan(notes(save)[0]!.indexOf("## 明细"));
    // 报错提示条上也带:记录没有界面读口,只落记录等于还得再花一次生成才看得到
    expect(vi.mocked(toast.error).mock.calls.some(([text]) => String(text).includes("已保留上一有效版本") && String(text).includes("1 镜站位不在九宫格") && String(text).includes("#1"))).toBe(true);
  });

  it("走真 store(不桩落库动作):表照常入库且站位原样,存档与模型原文逐字相等,提示记录恰好一条且章与来源对得上", async () => {
    setupMode("Other_manual");
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: board("左上格", "无台词") });
    const { result } = renderPlanningActions({ saveAgentWorkData: useStudioStore.getState().saveAgentWorkData });
    await act(async () => { await result.current.handleStoryboardTable("chapter-002"); });
    const state = useStudioStore.getState();
    const shots = state.storyboards.filter((item) => item.episodeId === "chapter-002");
    expect(shots).toHaveLength(1);
    expect(shots[0]?.shotSemantics?.visibleCharacters[0]?.position).toBe("左上格");
    const work = state.agentWorkData.filter((item) => item.episodeId === "chapter-002");
    expect(work.filter((item) => item.key === "storyboardTable").map((item) => item.data)).toEqual([board("左上格", "无台词")]);
    const reports = work.filter((item) => item.key === "supervisionReport" && item.data.includes("九宫格站位"));
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ episodeId: "chapter-002", sourceId: "chapter-002", revision: 1 });
    expect(reports[0]?.data).toContain("镜 1 甲「左上格」");
    expect(successToasts()).toEqual([expect.stringContaining("1 镜站位不在九宫格")]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 桥动作入口防连点(1206 R-A,design §3.1)。时刻乙:画布动作已被宿主取走、付费生成
// 还没跑完,此时再点一下——此前非道劫档没有锁,必再起一次付费生成。修法:锁扩到
// 两档(判与放都不分档)+ 桥入口 startPaidGenerationFromBridge 同步判锁,拦下即抛
// 可读原因(消费器按失败结局回执,画布节点显「失败:…」;画布侧零改动)。
// 夹具前提:文件级 beforeEach 把 startAgentRun 设成一调就抛,凡走到模型调用的例都
// 先调 stubAgentRunLifecycle()——不调就到不了 aiManager.textStream,红绿原因都不对。
// ─────────────────────────────────────────────────────────────────────────────

type PaidActionId = "generate-director-plan" | "generate-storyboard-table";

describe("桥动作入口防连点(1206 R-A)", () => {
  /** 排空微任务:桥入口不等生成(返回 void),第一笔的推进只能靠排空后观察副作用。 */
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** 通用档分镜表合法产出:表头与出镜语义列同「道劫分镜写回审核」组的 12 秒表(180 帽内)。 */
  const STORYBOARD_TABLE_OUTPUT = [
    "<storyboardTable>",
    "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    `| 1 | 码头雨落 | 码头 | [码头] | 12 | 近景 | 静止 | 雨落 | 未设 | 未设 | 未设 | 无台词 | 未指定 | [scene-dock] | ${JSON.stringify({ sceneViewpointId: "dock", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨落", actionOut: "雨落" })} |`,
    "</storyboardTable>",
  ].join("\n");
  const validOutput = (id: PaidActionId) => (id === "generate-director-plan" ? AUDITABLE_PLAN_OUTPUT : STORYBOARD_TABLE_OUTPUT);

  /** 通用档落位:run 生命周期走通、分镜整章替换拦成桩(第一笔要真写回才算「照常跑完」)。 */
  function setupGenericWriteback() {
    stubAgentRunLifecycle();
    const saveScriptPlan = vi.fn() as unknown as ReturnType<typeof useStudioStore.getState>["saveScriptPlan"];
    const saveAgentWorkData = vi.fn(() => "work-wp7") as unknown as ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"];
    useStudioStore.setState({ replaceStoryboardsForEpisode: vi.fn() });
    return { saveScriptPlan, saveAgentWorkData };
  }

  beforeEach(() => {
    // 既例排的 mockResolvedValueOnce / mockImplementationOnce 不因 clearAllMocks 清空:
    // 每例先重置实现,让模型调用序列只由本例自己排。
    vi.mocked(aiManager.textStream).mockReset();
  });

  afterEach(() => {
    // 消费器把派发收据落在 localStorage(comfy-bridge-action-consumer.ts),例间清掉
    window.localStorage.removeItem("mystudio-comfy-action-receipts-v1");
  });

  it.each(["generate-director-plan", "generate-storyboard-table"] as const)("钩级·通用档 %s:第一笔挂在模型调用上,经桥入口再点 → 抛可读原因、模型仍 1 次,第一笔照常写回", async (id) => {
    const { saveScriptPlan, saveAgentWorkData } = setupGenericWriteback();
    let release!: (value: { success: boolean; text: string }) => void;
    vi.mocked(aiManager.textStream).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderPlanningActions({ saveScriptPlan, saveAgentWorkData });
    const click = () => result.current.startPaidGenerationFromBridge({ id, label: "测试", targetStage: "storyboard" });

    await act(async () => { click(); await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);

    expect(click).toThrow(/没有执行/);
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    // 被拦下的那一下没起 run:此刻 run 只有第一笔那一轮,且尚未收尾
    expect(useStudioStore.getState().startAgentRun).toHaveBeenCalledTimes(1);

    await act(async () => { release({ success: true, text: validOutput(id) }); await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().finishAgentRun).toHaveBeenCalledTimes(1);
    if (id === "generate-director-plan") expect(saveScriptPlan).toHaveBeenCalledTimes(1);
    else expect(saveAgentWorkData).toHaveBeenCalledWith("storyboardTable", STORYBOARD_TABLE_OUTPUT, "chapter-002", expect.anything());
  });

  it("消费器加真钩·乙:第一下已派发、生成未完时再点第二下 → 模型仍 1 次、回执 ok:false 且含「没有执行」、消费在生成未完时已返回", async () => {
    const { saveScriptPlan, saveAgentWorkData } = setupGenericWriteback();
    let release!: (value: { success: boolean; text: string }) => void;
    vi.mocked(aiManager.textStream).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderPlanningActions({ saveScriptPlan, saveAgentWorkData });

    let queueSequence = 0;
    const queueId = `wp7-paid-lock-${++queueSequence}`;
    const first = { id: 1, kind: "generate-director-plan", originProjectId: "project-1", originEpisodeId: "chapter-002", note: "" };
    const second = { id: 2, kind: "generate-director-plan", originProjectId: "project-1", originEpisodeId: "chapter-002", note: "补充要求" };
    let queued = [first];
    const client = {
      getBridgeActions: vi.fn(async (cursor: number) => ({ cursor, queueId, items: queued.map((item) => ({ ...item })) })),
      ackBridgeActions: vi.fn(async (_upTo: number, _queueId?: string, ids?: number[]): Promise<number | null> => {
        queued = queued.filter((item) => !ids?.includes(item.id));
        return ids?.length ?? 0;
      }),
    };
    const onResult = vi.fn();
    const onError = vi.fn();
    // 处理器形状照宿主 handlerFor(ComfyCanvasStudio.tsx):付费 kind → () => handler(item.note || "")
    const options = {
      client,
      projectId: "project-1",
      episodeId: "chapter-002",
      isActive: () => true,
      handlerFor: (item: { kind: string; note?: string }) => (item.kind === "generate-director-plan"
        ? () => result.current.startPaidGenerationFromBridge({ id: "generate-director-plan", label: "生成导演规划", targetStage: "storyboard", userInstruction: item.note ?? "" })
        : undefined),
      onError,
      onResult,
    };

    // 第一拍:不等挂起的生成,消费 Promise 已返回;回执 (first, true, "")
    await act(async () => { await consumeComfyBridgeActions(options); });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith(first, true, "");
    expect(client.ackBridgeActions).toHaveBeenCalledWith(1, queueId, [1]);
    expect(queued).toEqual([]);
    await act(async () => { await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().finishAgentRun).not.toHaveBeenCalled();

    // 第二拍:第二下到达时第一下仍挂在模型调用上
    queued = [second];
    await act(async () => { await consumeComfyBridgeActions(options); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().startAgentRun).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenLastCalledWith(second, false, expect.stringContaining("没有执行"));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ message: expect.stringContaining("付费生成") }));
    expect(client.ackBridgeActions).toHaveBeenLastCalledWith(2, queueId, [2]);
    expect(queued).toEqual([]);

    // 放开第一笔,等它写回完成
    await act(async () => { release({ success: true, text: AUDITABLE_PLAN_OUTPUT }); await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(saveScriptPlan).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().finishAgentRun).toHaveBeenCalledTimes(1);
  });

  it.each(["generate-director-plan", "generate-storyboard-table"] as const)("钩级·道劫档 %s:第一笔挂在审核上,经桥入口再点 → 抛、模型调用数不增,第一笔照常写回", async (secondId) => {
    // 道劫档布置照「道劫分镜写回审核」组的既例(审核期间再次点击不增加调用)
    const sourceText = "码头雨落。";
    const reviewPass = STORYBOARD_AUDIT_PASS;
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    const replace = vi.fn();
    const save = vi.fn(() => "board-wp7") as unknown as ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"];
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-002", index: 2, title: "章", sourceText, importedAt: 1 }],
      agentWorkData: [{ id: "work-draft-002", key: "scriptDraft", episodeId: "chapter-002", data: sourceText, createdAt: 1, updatedAt: 1 }],
      scriptPlans: [{ ...planForChapter(), theme: "码头雨落", visualStyle: "未设", narrativeRhythm: "雨落持续", soundDirection: "未指定", transitions: "无跨场转场" }],
      replaceStoryboardsForEpisode: replace,
    });
    let resolveReview!: (value: { success: boolean; text: string }) => void;
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: STORYBOARD_TABLE_OUTPUT })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveReview = resolve; }));
    const { result } = renderPlanningActions({ saveAgentWorkData: save });

    await act(async () => {
      result.current.startPaidGenerationFromBridge({ id: "generate-storyboard-table", label: "测试", targetStage: "storyboard" });
      await flush();
    });
    // 生成 1 次 + 审核 1 次(挂起)
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(replace).not.toHaveBeenCalled();

    expect(() => result.current.startPaidGenerationFromBridge({ id: secondId, label: "测试", targetStage: "storyboard" })).toThrow(/没有执行/);
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);

    await act(async () => { resolveReview({ success: true, text: reviewPass }); await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("storyboardTable", STORYBOARD_TABLE_OUTPUT, "chapter-002", expect.anything());
  });

  it.each(["generate-director-plan", "generate-storyboard-table"] as const)("通用档 %s:第一笔跑完锁已放,之后再点照常再起", async (id) => {
    const { saveScriptPlan, saveAgentWorkData } = setupGenericWriteback();
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: true, text: validOutput(id) });
    const { result } = renderPlanningActions({ saveScriptPlan, saveAgentWorkData });
    const click = () => result.current.startPaidGenerationFromBridge({ id, label: "测试", targetStage: "storyboard" });

    await act(async () => { click(); await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().finishAgentRun).toHaveBeenCalledTimes(1);

    expect(click).not.toThrow();
    await act(async () => { await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(useStudioStore.getState().finishAgentRun).toHaveBeenCalledTimes(2);
  });

  it.each(["generate-director-plan", "generate-storyboard-table"] as const)("通用档 %s:上锁后在 try 里早退(源记忆读不到)也放锁,之后再点照常放行", async (id) => {
    const { saveScriptPlan, saveAgentWorkData } = setupGenericWriteback();
    vi.mocked(readSourceMemoryActionContext).mockResolvedValueOnce({ success: false, code: "resident-memory-too-large", error: "源记忆读取失败(测试)" });
    vi.mocked(aiManager.textStream).mockResolvedValue({ success: true, text: validOutput(id) });
    const { result } = renderPlanningActions({ saveScriptPlan, saveAgentWorkData });
    const click = () => result.current.startPaidGenerationFromBridge({ id, label: "测试", targetStage: "storyboard" });

    await act(async () => { click(); await flush(); });
    expect(toast.error).toHaveBeenCalledWith("源记忆读取失败(测试)");
    expect(aiManager.textStream).not.toHaveBeenCalled();

    expect(click).not.toThrow();
    await act(async () => { await flush(); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().finishAgentRun).toHaveBeenCalledTimes(1);
  });

  it("源契约:S/index.tsx 两个付费回调改调桥入口,入参形状不变,不再直接 void 派发器", () => {
    const source = readFileSync(join(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    // 入参就是今天传给 handleProductionNodeAction 的那个对象,一项不多不少
    expect(source).toContain('viewModel.startPaidGenerationFromBridge({\n        id: "generate-director-plan",\n        label: "生成导演规划",\n        targetStage: "storyboard",\n        userInstruction: note ?? "",\n      })');
    expect(source).toContain('viewModel.startPaidGenerationFromBridge({\n        id: "generate-storyboard-table",\n        label: "生成分镜表",\n        targetStage: "storyboard",\n        userInstruction: note ?? "",\n      })');
    expect(source).not.toContain('void viewModel.handleProductionNodeAction({\n        id: "generate-director-plan"');
    expect(source).not.toContain('void viewModel.handleProductionNodeAction({\n        id: "generate-storyboard-table"');
    // 重建轨道不走桥入口(桥入口只收两个付费 kind),照旧直接派发
    expect(source).toContain('void viewModel.handleProductionNodeAction({\n        id: "rebuild-workbench-tracks"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 保真门(任务 10-27-daojie-narrative-fidelity L2,设计稿第 5 节)。导演规划与分镜表是正式下游:
// 本章最新剧本稿带着新契约元信息而没就绪时,两个入口(含画布桥入口)都在模型调用前挡下,不回落到
// 更旧的稿或原文;就绪才放行,分镜用的规划还必须基于这条稿。生成与审核进行期间项目、章、原文、稿、
// 审核、裁定各自变过,正式写回为零。不带元信息的历史稿照旧(上面各组用例就是它的回归)。
// ─────────────────────────────────────────────────────────────────────────────

describe("保真门:导演规划与分镜表入口(任务 10-27 L2)", () => {
  const EPISODE = "chapter-002";
  const END = RESCUE_SOURCE.length;
  const OMITTED = `source:0:0:${END}:omitted`;
  type StampOptions = { id?: string; updatedAt?: number; omitted?: boolean; decision?: "accepted" | "rejected"; audited?: boolean };
  /** 盖了戳的剧本稿(正文与原文相同)。omitted:原文那一句成了一条重要遗漏;decision 给它一条裁定。 */
  const stamped = (options: StampOptions = {}): AgentWorkData => {
    const id = options.id ?? "work-fid";
    const updatedAt = options.updatedAt ?? 1;
    const audit: NonNullable<NarrativeFidelityMetadata["audit"]> = {
      protocolVersion: "bidirectional-v1", technicallyValid: true,
      sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: END, category: "fact",
        importance: options.omitted ? "important" : "ordinary", disposition: options.omitted ? "omitted" : "preserved",
        medium: options.omitted ? "none" : "image", knowledgeAttributionChanged: false,
        outputQuoteIndexes: options.omitted ? [] : [0], reason: options.omitted ? "救人一事被略去" : "保留救人事件" }] }],
      decisionItems: options.omitted ? [{ itemId: OMITTED, sourceQuoteIndex: 0, sourceStart: 0, sourceEnd: END, disposition: "omitted" }] : [],
    };
    return {
      id, key: "scriptDraft", episodeId: EPISODE, data: RESCUE_SOURCE, createdAt: updatedAt, updatedAt,
      narrativeFidelity: {
        contractVersion: "narrative-fidelity-v1", projectId: "project-1", episodeId: EPISODE,
        sourceFingerprint: narrativeSourceFingerprint("project-1", EPISODE, RESCUE_SOURCE),
        draftFingerprint: narrativeDraftFingerprint(RESCUE_SOURCE),
        reviewTarget: { entryId: id, updatedAt }, auditProtocol: "bidirectional-v1",
        audit: options.audited === false ? null : audit,
        decisions: options.decision ? [{ itemId: OMITTED, decision: options.decision, decidedAt: 1 }] : [],
        decisionRevision: options.decision ? 1 : 0,
      },
    };
  };
  const chapter = (text = RESCUE_SOURCE) => ({ id: EPISODE, index: 2, title: "章", sourceText: text, importedAt: 1 });
  const plan = (sourceScript?: { entryId: string; updatedAt: number }, scriptText = RESCUE_SOURCE) => ({
    ...planForChapter(), theme: "救人片段", visualStyle: "克制", narrativeRhythm: "克制", soundDirection: "未指定", transitions: "无跨场转场",
    ...(sourceScript ? { sourceScript, scriptFingerprint: scriptPlanSourceFingerprint(EPISODE, scriptText) } : {}),
  });
  const setup = (options: { drafts?: AgentWorkData[]; plan?: ReturnType<typeof plan>; generic?: boolean } = {}) => {
    vi.mocked(aiManager.textStream).mockReset();
    stubAgentRunLifecycle();
    useProjectStore.setState({ activeProjectId: "project-1" });
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: options.generic ? "generic-manual" : "Daojie_xianxia" },
      activeChapterId: EPISODE,
      novelChapters: [chapter()],
      agentWorkData: options.drafts ?? [stamped()],
      scriptPlans: [options.plan ?? plan({ entryId: "work-fid", updatedAt: 1 })],
      replaceStoryboardsForEpisode: vi.fn(),
    });
  };
  /** 分镜表合法产出:表头与出镜语义列同「道劫分镜写回审核」组的 12 秒表。 */
  const board = [
    "<storyboardTable>",
    "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    `| 1 | 码头雨落 | 码头 | [码头] | 12 | 近景 | 静止 | 雨落 | 未设 | 未设 | 未设 | 无台词 | 未指定 | [scene-dock] | ${JSON.stringify({ sceneViewpointId: "dock", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨落", actionOut: "雨落" })} |`,
    "</storyboardTable>",
  ].join("\n");
  /** 分镜审核通过信封,原文范围改成救人一句的长度。 */
  const boardReviewPass = STORYBOARD_AUDIT_PASS.replace('"sourceEnd":5', `"sourceEnd":${END}`);
  const save = vi.fn((_key: string) => "work");
  const planSave = vi.fn();
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** 正式写回一个都没发生:规划没落、导演规划/分镜表条目没存、分镜没替换。 */
  const expectNoFormalWrite = () => {
    expect(planSave).not.toHaveBeenCalled();
    expect(save.mock.calls.some(([key]) => key === "directorPlan" || key === "storyboardTable")).toBe(false);
    expect(useStudioStore.getState().replaceStoryboardsForEpisode).not.toHaveBeenCalled();
  };

  const blockedDrafts = [
    { label: "有待裁项", draft: stamped({ omitted: true }), reason: "待裁定" },
    { label: "重要删改被拒绝", draft: stamped({ omitted: true, decision: "rejected" }), reason: "已被拒绝" },
    { label: "手工改过、还没重审", draft: stamped({ audited: false }), reason: "还没有经过保真审核" },
    { label: "原文变过、绑定过期", draft: stamped(), reason: "绑定已过期", changed: true },
  ];
  it.each(blockedDrafts)("最新稿$label:导演规划与分镜表都在模型调用前挡下,不回落到更旧的稿", async ({ draft, reason, changed }) => {
    setup({ drafts: [stamped({ id: "work-old", updatedAt: 0 }), draft] });
    if (changed) useStudioStore.setState({ novelChapters: [chapter(`${RESCUE_SOURCE}后来下起了雨。`)] });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => {
      await result.current.handleDirectorPlan(EPISODE);
      await result.current.handleStoryboardTable(EPISODE);
    });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(useStudioStore.getState().startAgentRun).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(reason));
    // 挡在「规划过期」「剧本未审」那两条软提示之前,不出现「本次继续生成」
    expect(toast.warning).not.toHaveBeenCalled();
    expectNoFormalWrite();
  });

  it("分镜表:规划的来源戳对了但正文指纹不是这条稿的(被换过内容):同样挡下,模型零调用", async () => {
    const readyPlan = { ...plan({ entryId: "work-fid", updatedAt: 1 }), scriptFingerprint: scriptPlanSourceFingerprint(EPISODE, "被换过的另一段正文") };
    setup({ plan: readyPlan });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleStoryboardTable(EPISODE); });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("重新生成导演规划"));
    expectNoFormalWrite();
  });

  it("最新稿已就绪:导演规划过审核后落库,分镜表过审核后替换分镜", async () => {
    setup({ drafts: [stamped({ omitted: true, decision: "accepted" })] });
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: RESCUE_PLAN_OUTPUT })
      .mockResolvedValueOnce({ success: true, text: rescueReviewResponse() })
      .mockResolvedValueOnce({ success: true, text: board })
      .mockResolvedValueOnce({ success: true, text: boardReviewPass });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => {
      await result.current.handleDirectorPlan(EPISODE);
      await result.current.handleStoryboardTable(EPISODE);
    });
    expect(aiManager.textStream).toHaveBeenCalledTimes(4);
    expect(planSave).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().replaceStoryboardsForEpisode).toHaveBeenCalledTimes(1);
    expect(save.mock.calls.some(([key]) => key === "storyboardTable")).toBe(true);
  });

  it.each([
    ["指向更旧的稿", { entryId: "work-old", updatedAt: 0 }],
    ["没有来源戳", undefined],
  ] as const)("分镜表:导演规划%s时不能借用新稿的裁定,模型调用前挡下", async (_label, sourceScript) => {
    setup({ plan: plan(sourceScript) });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleStoryboardTable(EPISODE); });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("重新生成导演规划"));
    expect(toast.warning).not.toHaveBeenCalled();
    expectNoFormalWrite();
  });

  it.each(["generate-director-plan", "generate-storyboard-table"] as const)("画布桥入口 %s 同样被挡:模型零调用,提示阻断理由", async (id) => {
    setup({ drafts: [stamped({ omitted: true })] });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => {
      result.current.startPaidGenerationFromBridge({ id, label: "测试", targetStage: "storyboard" });
      await flush();
    });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("待裁定"));
    expectNoFormalWrite();
  });

  it("题材开关关掉也挡:带元信息的稿不因当前选的是通用手册而放行", async () => {
    setup({ generic: true, drafts: [stamped({ omitted: true })] });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("待裁定"));
  });

  type Ready = AgentWorkData;
  const drifts: Array<[string, (ready: Ready) => void]> = [
    ["项目", () => useProjectStore.setState({ activeProjectId: "project-2" })],
    ["章", () => useStudioStore.setState({ activeChapterId: "chapter-001" })],
    ["原文", () => useStudioStore.setState({ novelChapters: [chapter(`${RESCUE_SOURCE}后来下起了雨。`)] })],
    ["稿", (ready) => useStudioStore.setState({ agentWorkData: [ready, { ...ready, id: "work-later", updatedAt: 2, narrativeFidelity: undefined }] })],
    ["审核", (ready) => useStudioStore.setState({ agentWorkData: [{ ...ready, narrativeFidelity: { ...ready.narrativeFidelity!, audit: null } }] })],
    ["裁定", (ready) => useStudioStore.setState({ agentWorkData: [{ ...ready, narrativeFidelity: { ...ready.narrativeFidelity!, decisions: [], decisionRevision: 2 } }] })],
  ];
  // 通用档没有既有的写回版本锁:这里只靠保真门
  it.each(drifts)("通用档·生成期间%s变过:导演规划不写回", async (_label, change) => {
    const ready = stamped({ omitted: true, decision: "accepted" });
    setup({ generic: true, drafts: [ready] });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      change(ready);
      return { success: true, text: RESCUE_PLAN_OUTPUT };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("未写回"));
    expect(useStudioStore.getState().failAgentRun).toHaveBeenCalledTimes(1);
    expectNoFormalWrite();
  });
  it.each([drifts[1]!, drifts[5]!])("通用档·生成期间%s变过:分镜表不写回", async (_label, change) => {
    const ready = stamped({ omitted: true, decision: "accepted" });
    setup({ generic: true, drafts: [ready] });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      change(ready);
      return { success: true, text: board };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleStoryboardTable(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("未写回"));
    expectNoFormalWrite();
  });
  it("道劫档·审核期间切了章:既有的版本锁看不到切章,保真门补上,规划不写回", async () => {
    setup();
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: RESCUE_PLAN_OUTPUT })
      .mockImplementationOnce(async () => {
        useStudioStore.setState({ activeChapterId: "chapter-001" });
        return { success: true, text: rescueReviewResponse() };
      });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expectNoFormalWrite();
  });
  it("道劫档·生成期间裁定被撤销:不再发审核请求,规划不写回", async () => {
    const ready = stamped({ omitted: true, decision: "accepted" });
    setup({ drafts: [ready] });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      useStudioStore.setState({ agentWorkData: [{ ...ready, narrativeFidelity: { ...ready.narrativeFidelity!, decisions: [], decisionRevision: 2 } }] });
      return { success: true, text: RESCUE_PLAN_OUTPUT };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expectNoFormalWrite();
  });
  it("源记忆读取期间原文变过:模型请求都不发", async () => {
    setup();
    vi.mocked(readSourceMemoryActionContext).mockImplementationOnce(async () => {
      useStudioStore.setState({ novelChapters: [chapter(`${RESCUE_SOURCE}后来下起了雨。`)] });
      return { success: true, context: "", archiveStatus: "empty" as const };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    // 产品里只有派发器调用这两个入口;模型调用之前的异常由它的整体 catch 现形为 toast
    await act(async () => {
      await result.current.handleProductionNodeAction({ id: "generate-director-plan", targetStage: "scriptPlan" });
    });
    expect(aiManager.textStream).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("未写回"));
    expectNoFormalWrite();
  });
  it("历史稿发起的动作:生成期间最新稿变成了候审稿,同样不写回", async () => {
    const legacy: AgentWorkData = { id: "work-legacy", key: "scriptDraft", episodeId: EPISODE, data: RESCUE_SOURCE, createdAt: 1, updatedAt: 1 };
    setup({ generic: true, drafts: [legacy] });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      useStudioStore.setState({ agentWorkData: [legacy, stamped({ updatedAt: 2, omitted: true })] });
      return { success: true, text: RESCUE_PLAN_OUTPUT };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("未写回"));
    expectNoFormalWrite();
  });
  it("历史稿发起的动作:生成期间换的是另一条历史稿,照旧写回(原有行为不变)", async () => {
    const legacy: AgentWorkData = { id: "work-legacy", key: "scriptDraft", episodeId: EPISODE, data: RESCUE_SOURCE, createdAt: 1, updatedAt: 1 };
    setup({ generic: true, drafts: [legacy] });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      useStudioStore.setState({ agentWorkData: [legacy, { ...legacy, id: "work-legacy-2", updatedAt: 2 }] });
      return { success: true, text: RESCUE_PLAN_OUTPUT };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(planSave).toHaveBeenCalledTimes(1);
  });
  it("道劫档·结构修复期间原文变过:不再发审核请求", async () => {
    setup();
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: "不成结构的规划" })
      .mockImplementationOnce(async () => {
        useStudioStore.setState({ novelChapters: [chapter(`${RESCUE_SOURCE}后来下起了雨。`)] });
        return { success: true, text: RESCUE_PLAN_OUTPUT };
      });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleDirectorPlan(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expectNoFormalWrite();
  });
  it("道劫档·分镜生成期间切了章:不再发审核请求", async () => {
    setup();
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      useStudioStore.setState({ activeChapterId: "chapter-001" });
      return { success: true, text: board };
    });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleStoryboardTable(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expectNoFormalWrite();
  });
  it("道劫档·分镜审核期间切了章:分镜不替换", async () => {
    setup();
    vi.mocked(aiManager.textStream)
      .mockResolvedValueOnce({ success: true, text: board })
      .mockImplementationOnce(async () => {
        useStudioStore.setState({ activeChapterId: "chapter-001" });
        return { success: true, text: boardReviewPass };
      });
    const { result } = renderPlanningActions({ saveAgentWorkData: save, saveScriptPlan: planSave });
    await act(async () => { await result.current.handleStoryboardTable(EPISODE); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expectNoFormalWrite();
  });
});
