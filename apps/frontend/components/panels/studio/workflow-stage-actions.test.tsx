// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AssetsTab } from "./AssetsTab";
import { eventBus } from "@/lib/events/event-bus";
import { ScriptAssetManagementTab } from "./ScriptAssetManagementTab";
import { ScriptAssetGenerationTab } from "./ScriptAssetGenerationTab";
import { StudioAssetDetailView } from "@/components/panels/assets/StudioAssetDetailView";
import { useAssetDetailViewStore } from "@/stores/assets/asset-detail-view-store";
import { WorkbenchTab } from "./WorkbenchTab";
import { collectDerivedAssetGenerationTasks, useProductionPlanningActions } from "./useProductionPlanningActions";
import { useNovelPipelineActions } from "./useNovelPipelineActions";
import { useScriptStageActions } from "./useScriptStageActions";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import { useSceneStore } from "@/stores/library/scene-store";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StoryboardItem } from "@/types/studio";
import { EXTENDED_VISUAL_MANUAL_SEED_ID } from "@/lib/studio/visual-manual-classification";
import { buildStudioManualsFromSkillFiles } from "@/lib/studio/manuals";
import {
  formatScriptPlanContext,
  resolveProductionEpisodeId,
  resolveScriptPlanEpisodeId,
  resolveScriptTextForEpisode,
  scriptPlanSourceFingerprint,
} from "./workflow-helpers";

/** 1120 详情独立页:行点击=跨 tab 下钻(detail-view store 落 target);本文件无
 *  AssetsView 宿主,点行后手动挂详情视图承接旧「弹窗内交互」链(分配音色双写/
 *  关闭刷新)。 */
function renderDetailViewFromStore() {
  const target = useAssetDetailViewStore.getState().target;
  if (!target) throw new Error("row click did not set the detail-view target");
  return render(
    <StudioAssetDetailView
      asset={target}
      onBack={() => useAssetDetailViewStore.getState().close()}
    />,
  );
}

const assetOrchestratorMocks = vi.hoisted(() => ({
  generateAsset: vi.fn(),
}));

const aiManagerMocks = vi.hoisted(() => ({
  generateImage: vi.fn(),
  resolve: vi.fn(),
  text: vi.fn(),
  textStream: vi.fn(),
}));

vi.mock("@/lib/studio/asset-generation-orchestrator", () => ({
  generateAsset: assetOrchestratorMocks.generateAsset,
}));

vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    generateImage: aiManagerMocks.generateImage,
    resolve: aiManagerMocks.resolve,
    text: aiManagerMocks.text,
    textStream: aiManagerMocks.textStream,
  },
}));

(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

(globalThis as any).IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
};

(globalThis as any).matchMedia ??= () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});

// cmdk 首项选中/键盘导航的高亮 effect 调 scrollIntoView,jsdom 未实现该 API,
// 补最小桩(照 script-tab.test 先例;本文件因资产页挂 ChapterSwitchSelect 弹窗而需要)
Element.prototype.scrollIntoView ??= function scrollIntoViewStub() {};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete (window as any).studioAssets;
  delete (window as any).imageStorage;
  delete (window as any).projectFiles;
  delete (window as any).electronAPI;
  delete (window as any).diagnosticsLog;
  delete (window as any).remotionChapterManifest;
  delete (window as any).remotionStudio;
  delete (window as any).sourceMemory;
  delete (window as any).fileStorage;
});

function weakThreeBlockDirectorPlan() {
  return [
    "<scriptPlan>",
    "",
    "## 分场汇总表",
    "| 场次 | 场景名 | 台词条数 | 台词字数 | 情绪浓度 | 情绪基调（含 X→Y） |",
    "|---|---|---:|---:|---:|---|",
    "| Sc1 | 金水河码头·监工逼矿与独孤入镇 | 7 | 35 | 7 | 码头压迫→隐忍相救 |",
    "| Sc2 | 悦来客栈·落脚显剑与旧仇牵引 | 16 | 71 | 6 | 市井冷峻→旧痛压回 |",
    "",
    "## 逐场注意事项",
    "- **Sc1**：独孤错身轻拨朽木救下小杂役，却不暴露身份。",
    "- **Sc2**：断剑露出后，独孤触及旧伤却没有拔剑。",
    "",
    "## 场间过渡",
    "| 场间 | 过渡方式 | 说明 |",
    "|---|---|---|",
    "| Sc1 → Sc2 | 硬切 | 从码头矿筐切到客栈铜钱 |",
    "</scriptPlan>",
  ].join("\n");
}

function validSixSectionDirectorPlan() {
  return [
    "<scriptPlan>",
    "# 《道劫第一章》导演创作规划",
    "",
    "## ① 主题立意与叙事核心",
    "核心主题：被宗门火印压住的小镇里，独孤剑尘以不暴露实力的方式救下弱者，并从晏燎身上看见被压制的微光。情感主线从码头的冷硬压迫，转入客栈旧案的克制疼痛，再落到塾馆少年命数的短暂燃起，最终以灵舟压境形成第一章钩子。观众离场时应记住灰衫、断剑、残卷和少年掌心的暗红一息。",
    "",
    "## ② 视觉风格与画面基调",
    "画面基调遵循宣纸淡彩工笔与青绿山水的低饱和质感，人物轮廓靠细密线描和旧金纹理保持识别。构图以偏侧留白、门框压迫、栈道纵深和柜台阻隔表现阶层距离；镜头运动以定镜、缓推、轻微横移为主，禁止写实摄影、三维塑料感、赛璐璐高饱和和画面文字叠加。角色服装、剑包、铜钱、残卷的位置要跨场连续。",
    "",
    "## ③ 叙事结构与节奏规划",
    "叙事按四个戏剧单元推进：Sc1 用码头劳役建立压迫和独孤隐性救人，Sc2 用客栈铜钱与断剑揭开旧案线索，Sc3 用塾馆夜课把晏燎的命数推到观众面前，Sc4 用残卷裂纹和灵舟逼近完成追杀倒计时。节奏先慢压，再短促点燃，最后收成安静而危险的钩子，不把解说塞满每个镜头。",
    "",
    "## ④ 分场景情绪与画面意图",
    "",
    "### Sc1 金水河码头 晨/外",
    "- **情绪目标**：让观众先感到苦力被制度压扁，再看到独孤只动半寸就让灾祸偏开，救人但不显圣。",
    "- **氛围方向**：压迫、冷硬、隐忍。",
    "- **镜头意图**：",
    "  - 大远景排出藤筐、矿石、苦力队列，让码头像吞人的机器。",
    "  - 中景跟住独孤草鞋滑半寸，矿石砸空，小杂役跌入船影边缘。",
    "  - 赵四挥鞭与独孤背影错开，强调他不和权力正面冲撞。",
    "- **空间叙事**：前景朽木栈道，中景赵四和小杂役，背景金水河船影层层压向人物。",
    "- **连续性锚点**：灰衫、破草鞋、油布剑包、袖中残卷和太一宗火印必须保留。",
    "",
    "### Sc2 悦来客栈 夜/内",
    "- **情绪目标**：把独孤的贫困、旧伤和断剑线索收进狭窄斗室，让观众靠近他的秘密但仍不知道全貌。",
    "- **氛围方向**：戒备、逼仄、旧痛翻涌。",
    "- **镜头意图**：",
    "  - 柜台正反打让掌柜隔着账册审视独孤，人物被柜台压低。",
    "  - 两枚绿锈铜钱落下后切到油布剑包，钱与剑形成旧案关联。",
    "  - 斗室内揭开三层油布，断剑断口进入特写但不做炫技展示。",
    "- **空间叙事**：大堂、楼梯、走廊、斗室逐层收紧，门框像牢笼一样压住人物。",
    "- **连续性锚点**：铜钱数量、账册位置、腕侧旧疤、断剑断口和油布折痕不能漂移。",
    "",
    "## ⑤ 声音方向",
    "逐场声音要服务压迫和微光：Sc1 用铁链拖石、矿筐碎裂、鞭梢破空和苦力压低的喘息形成底噪，独孤救人瞬间收掉多余声源，只留矿石砸空；Sc2 用算盘珠、铜钱落柜、木梯轻响、油布摩擦和断剑低鸣承接旧案；Sc3 应以孩童呼吸、水缸闷响和枯枝折断突出晏燎被否定后的倔强；Sc4 用更鼓、纸页颤动、缆绳绷紧和灵舟破雾声完成倒计时。",
    "",
    "## ⑥ 转场与视觉连续性",
    "Sc1 到 Sc2 用矿筐裂口的墨痕硬切到客栈账册边缘，保留被压迫的质感；Sc2 到 Sc3 用断剑断口形状接塾馆门框，暗示旧伤寻找新因；Sc3 到 Sc4 用晏燎掌心余温接残卷新裂纹，把希望和杀机并置。连续性锚点包括独孤灰衫和油布剑包、绿锈铜钱、断剑断口、残卷裂纹、晏燎湿草鞋和暗红灵气。",
    "- Sc 1 → Sc 2：风格词=水墨晕染；氛围词=压迫",
    "- Sc 2 → Sc 3：风格词=形状匹配；氛围词=旧痛",
    "- Sc 3 → Sc 4：风格词=叠化；氛围词=杀机",
    "",
    "## ⑦ 衍生资产预划清单",
    "| 资产名 | 衍生状态 | 原因/出现段落 |",
    "|---|---|---|",
    "| 独孤剑尘 | 灰衫入镇态 | Sc1-Sc4 连续出镜 |",
    "</scriptPlan>",
  ].join("\n");
}

function installTextCompletionRuntime() {
  (window as any).electronAPI = { textCompletion: vi.fn(), textCompletionStream: vi.fn() };
}

function installDiagnosticsRuntime() {
  const write = vi.fn(async (entry: any) => ({
    ...entry,
    timestamp: "2026-07-09T00:00:00.000Z",
    level: entry.level ?? "info",
  }));
  (window as any).diagnosticsLog = { write };
  return write;
}

describe("workflow stage action surfaces", () => {
  it("resolves production steps to the chapter-scoped script instead of a stale default episode", () => {
    const store = {
      agentWorkData: [
        {
          id: "work-1",
          key: "scriptDraft",
          episodeId: "chapter-1",
          data: "第一章剧本",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "work-2",
          key: "scriptDraft",
          episodeId: "chapter-2",
          data: "第二章剧本",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      novelChapters: [
        {
          id: "chapter-1",
          index: 1,
          title: "第一章",
          sourceText: "第一章正文",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "chapter-2",
          index: 2,
          title: "第二章",
          sourceText: "第二章正文",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      scriptPlans: [{ id: "plan-1", episodeId: "chapter-1" }],
    } as unknown as ReturnType<
      typeof import("@/stores/studio/studio-store").useStudioStore.getState
    >;

    expect(resolveProductionEpisodeId(store)).toBe("chapter-2");
    expect(resolveScriptTextForEpisode(store, "chapter-2")).toBe("第二章剧本");
    expect(resolveScriptPlanEpisodeId(store)).toBe("chapter-1");
  });

  it("事件批次通过 facade 现读与检索各一次，只注入一个合并记忆块", async () => {
    installTextCompletionRuntime();
    aiManagerMocks.resolve.mockReturnValue({});
    aiManagerMocks.text.mockResolvedValue({
      success: true,
      text: "| 第1章 雨夜 | 晏燎 | 晏燎雨夜入城 | 强（主线启动） | 高 | 40秒 | 悬疑 |",
    });
    const readText = vi.fn(async () => ({
      success: true,
      text: "# 原著圣经\n\n## 一句话主线\n晏燎创建万劫圣宗。\n",
    }));
    const search = vi.fn(async () => ({
      success: true,
      hits: [{
        recordId: "r1",
        kind: "character",
        title: "晏燎",
        sourcePath: "novel/chapters/chapter-001.md",
        sourceSha256: "a".repeat(64),
        anchor: "chunk-1:第1章",
        freshness: "fresh",
        score: -1,
        snippet: "剑主",
      }],
    }));
    (window as any).projectFiles = { readText };
    (window as any).sourceMemory = { search };
    const updateNovelChapter = vi.fn();
    const { result } = renderHook(() => useNovelPipelineActions({
      activeProjectId: "dao-project",
      projectName: "道劫",
      saveAgentWorkData: vi.fn(),
      saveEntityExtraction: vi.fn(),
      updateNovelChapter,
    }));
    const chapters = [1, 2].map((index) => ({
      id: `chapter-00${index}`,
      index,
      volume: "正文卷",
      title: `第${index}章 雨夜`,
      sourceText: "晏燎雨夜入城。",
      importedAt: index,
    }));

    await act(async () => {
      await result.current.handleNovelEventAnalysis(chapters);
    });

    const nonLockReads = readText.mock.calls.filter((c: unknown[]) => !String((c[0] as { relativePath?: string } | undefined)?.relativePath ?? "").includes("storage-write-lock")).length;
    expect(nonLockReads).toBe(1); // D41 写锁读锁文件为合法旁路,不计入源记忆读取计数
    expect(search).toHaveBeenCalledTimes(1);
    expect(aiManagerMocks.text).toHaveBeenCalledTimes(2);
    for (const call of aiManagerMocks.text.mock.calls) {
      const user = String(call[0]?.messages?.[1]?.content);
      expect(user.match(/## 原著档案检索/g)).toHaveLength(1);
    }
    expect((window as any).sourceMemory.build).toBeUndefined();
    expect(updateNovelChapter).toHaveBeenCalled();
  });

  it("MEMORY 超限时事件分析在检索和 AI 请求前停止", async () => {
    installTextCompletionRuntime();
    aiManagerMocks.resolve.mockReturnValue({});
    const search = vi.fn(async () => ({ success: true, hits: [] }));
    (window as any).projectFiles = {
      readText: vi.fn(async () => ({ success: true, text: "记".repeat(4001) })),
    };
    (window as any).sourceMemory = { search };
    const { result } = renderHook(() => useNovelPipelineActions({
      activeProjectId: "dao-project",
      projectName: "道劫",
      saveAgentWorkData: vi.fn(),
      saveEntityExtraction: vi.fn(),
      updateNovelChapter: vi.fn(),
    }));

    await act(async () => {
      await result.current.handleNovelEventAnalysis([{
        id: "chapter-001",
        index: 1,
        volume: "正文卷",
        title: "第1章",
        sourceText: "正文",
        importedAt: 1,
      }]);
    });

    expect(search).not.toHaveBeenCalled();
    expect(aiManagerMocks.text).not.toHaveBeenCalled();
  });

  it("实体提取通过同一 facade 检索一次并在已知实体前注入单块", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useStudioStore.setState({
      agentWorkData: [{
        id: "script-draft-1",
        key: "scriptDraft",
        episodeId: "chapter-001",
        data: "晏燎走进道口镇。",
        createdAt: 1,
        updatedAt: 1,
      }],
      novelChapters: [{
        id: "chapter-001",
        index: 1,
        volume: "正文卷",
        title: "第1章",
        sourceText: "晏燎走进道口镇。",
        importedAt: 1,
      }],
      entityExtractions: [],
    });
    useCharacterLibraryStore.setState({ characters: [] });
    useSceneStore.setState({ scenes: [] });
    usePropsLibraryStore.setState({ items: [] });
    installTextCompletionRuntime();
    aiManagerMocks.text.mockResolvedValue({
      success: true,
      text: "| character | 晏燎 | | chapter-001 | 剑主 |",
    });
    const readText = vi.fn(async () => ({ success: true, text: "# 原著圣经\n\n## 主要人物\n- 晏燎：剑主\n" }));
    const search = vi.fn(async () => ({
      success: true,
      hits: [{
        recordId: "r1",
        kind: "character",
        title: "晏燎",
        sourcePath: "novel/chapters/chapter-001.md",
        sourceSha256: "a".repeat(64),
        anchor: "chunk-1:第1章",
        freshness: "fresh",
        score: -1,
        snippet: "剑主",
      }],
    }));
    (window as any).projectFiles = { readText };
    (window as any).sourceMemory = { search };
    const saveEntityExtraction = vi.fn();
    const { result } = renderHook(() => useNovelPipelineActions({
      activeProjectId: "dao-project",
      projectName: "道劫",
      saveAgentWorkData: vi.fn(),
      saveEntityExtraction,
      updateNovelChapter: vi.fn(),
    }));

    await act(async () => {
      await result.current.handleEntityExtraction("chapter-001");
    });

    const nonLockReads = readText.mock.calls.filter((c: unknown[]) => !String((c[0] as { relativePath?: string } | undefined)?.relativePath ?? "").includes("storage-write-lock")).length;
    expect(nonLockReads).toBe(1); // D41 写锁读锁文件为合法旁路,不计入源记忆读取计数
    expect(search).toHaveBeenCalledTimes(1);
    const user = String(aiManagerMocks.text.mock.calls[0]?.[0]?.messages?.[1]?.content);
    expect(user.match(/## 原著档案检索/g)).toHaveLength(1);
    expect(user.indexOf("## 原著档案检索")).toBeLessThan(user.indexOf("已知实体"));
    // 提取盖戳契约锁(1011 用户令/1012 评审补):落库实参的 scriptFingerprint 必须=
    // scriptPlanSourceFingerprint(与导演规划/章流水线发车指纹同公式零新造,types 注释契约);
    // 公式或 scriptText 源漂移(消费侧每次新提取即误报过期)此处必红——对照组=导演规划侧同款断言
    expect(saveEntityExtraction).toHaveBeenCalledTimes(1);
    const savedExtraction = saveEntityExtraction.mock.calls[0]?.[0] as { scriptFingerprint?: string };
    expect(savedExtraction?.scriptFingerprint).toBe(
      scriptPlanSourceFingerprint(
        "chapter-001",
        resolveScriptTextForEpisode(useStudioStore.getState(), "chapter-001"),
      ),
    );
  });

  it("剧本生成与审核各自现读/检索一次并复用单块上下文", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useProjectStore.setState({ activeProjectId: "dao-project" });
    const readText = vi.fn(async () => ({ success: true, text: "# 原著圣经\n\n## 一句话主线\n晏燎创建万劫圣宗。\n" }));
    const search = vi.fn(async () => ({
      success: true,
      hits: [{
        recordId: "r1",
        kind: "event",
        title: "雨夜入城",
        sourcePath: "novel/chapters/chapter-001.md",
        sourceSha256: "a".repeat(64),
        anchor: "chunk-1:第1章",
        freshness: "fresh",
        score: -1,
        snippet: "晏燎入城",
      }],
    }));
    (window as any).projectFiles = { readText };
    (window as any).sourceMemory = { search };
    aiManagerMocks.textStream.mockResolvedValue({ success: true, text: "# 道劫 EP01：雨夜\n\n## 剧情梗概\n\n正文" });
    const chapter = {
      id: "chapter-001",
      index: 1,
      volume: "正文卷",
      title: "第1章 雨夜",
      sourceText: "晏燎雨夜入城。",
      importedAt: 1,
    };
    const agentWorkData = [{
      id: "draft-1",
      key: "scriptDraft" as const,
      episodeId: chapter.id,
      data: "已有剧本",
      createdAt: 1,
      updatedAt: 1,
    }];
    const { result } = renderHook(() => useScriptStageActions({
      workflowConfig: useStudioStore.getState().workflowConfig,
      manualCatalog: { visual: [] } as any,
      projectName: "道劫",
      novelChapterCount: 1,
      agentWorkData,
      saveAgentWorkData: vi.fn(),
    }));

    await act(async () => {
      await result.current.handleScriptStage("scriptDraft", chapter);
      await result.current.handleStageReview("scriptDraft", chapter);
    });

    const nonLockReads = readText.mock.calls.filter((c: unknown[]) => !String((c[0] as { relativePath?: string } | undefined)?.relativePath ?? "").includes("storage-write-lock")).length;
    expect(nonLockReads).toBe(2); // D41 写锁读锁文件为合法旁路,不计入源记忆读取计数
    expect(search).toHaveBeenCalledTimes(2);
    expect(aiManagerMocks.textStream).toHaveBeenCalledTimes(2);
    for (const call of aiManagerMocks.textStream.mock.calls) {
      const joined = call[0]?.messages?.map((message: { content: string }) => message.content).join("\n") ?? "";
      expect(joined.match(/## 原著档案检索/g)).toHaveLength(1);
    }
  });

  it("分镜表使用项目 store fallback，并在 AI 前现读/检索一次", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useProjectStore.setState({ activeProjectId: "project-fallback" });
    useStudioStore.setState({
      agentWorkData: [{
        id: "script-draft-1",
        key: "scriptDraft",
        episodeId: "chapter-001",
        data: "晏燎雨夜走进道口镇。",
        createdAt: 1,
        updatedAt: 1,
      }],
      scriptPlans: [{
        id: "plan-1",
        episodeId: "chapter-001",
        sourceId: "chapter-001",
        revision: 1,
        theme: "雨夜入城",
        visualStyle: "水墨",
        narrativeRhythm: "缓入急收",
        sceneIntents: [],
        soundDirection: "雨声",
        transitions: "硬切",
        derivedAssetPlan: [],
      }],
      novelChapters: [],
      // D4/D3 门禁(GREEN 起):动作前须有本章提取批次
      entityExtractions: [{ id: "ext-001", episodeId: "chapter-001", characters: [], scenes: [], props: [] }],
    });
    installTextCompletionRuntime();
    const readText = vi.fn(async () => ({ success: true, text: "# 原著圣经\n\n## 一句话主线\n晏燎创建万劫圣宗。\n" }));
    const search = vi.fn(async () => ({
      success: true,
      hits: [{
        recordId: "r1",
        kind: "event",
        title: "雨夜入城",
        sourcePath: "novel/chapters/chapter-001.md",
        sourceSha256: "a".repeat(64),
        anchor: "chunk-1:第1章",
        freshness: "fresh",
        score: -1,
        snippet: "晏燎入城",
      }],
    }));
    (window as any).projectFiles = { readText };
    (window as any).sourceMemory = { search };
    aiManagerMocks.textStream.mockResolvedValue({ success: false, error: "stop-after-message" });
    const { result } = renderHook(() => useProductionPlanningActions({
      activeProjectId: undefined,
      productionEpisodeId: "chapter-001",
      manualCatalog: { visual: [] } as any,
      handleStageChange: vi.fn(),
      saveAgentWorkData: vi.fn(),
      saveScriptPlan: vi.fn(),
      saveSeriesBible: vi.fn(),
    }));

    await act(async () => {
      await result.current.handleStoryboardTable("chapter-001");
    });

    const nonLockReads = readText.mock.calls.filter((c: unknown[]) => !String((c[0] as { relativePath?: string } | undefined)?.relativePath ?? "").includes("storage-write-lock")).length;
    expect(nonLockReads).toBe(1); // D41 写锁读锁文件为合法旁路,不计入源记忆读取计数
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("project-fallback", expect.any(String), 4);
    // 2026-08-22 分镜表改流式(textStream,防网关 524)——断言改到 textStream 首调
    const system = String(aiManagerMocks.textStream.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(system.match(/## 原著档案检索/g)).toHaveLength(1);
  });

  it("keeps scene intents and derived assets in the director plan context", () => {
    const context = formatScriptPlanContext({
      id: "plan-1",
      episodeId: "chapter-1",
      theme: "夜访道口镇",
      visualStyle: "水墨暗夜",
      narrativeRhythm: "缓慢压迫",
      sceneIntents: [
        {
          sceneId: "Sc1",
          emotion: "压迫→隐忍",
          shotIntent: "低机位推进独孤剑尘入场",
          spatial: "道口镇街巷纵深",
        },
      ],
      soundDirection: "低频雨声",
      transitions: "雨声转场",
      derivedAssetPlan: [
        {
          parentAssetId: "c1",
          state: "雨夜湿衣",
          reason: "夜访道口镇多镜复用",
        },
      ],
    });

    expect(context).toContain("低机位推进独孤剑尘入场");
    expect(context).toContain("雨夜湿衣");
  });

  it("repairs weak three-block director plans before writeback", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    installTextCompletionRuntime();
    const diagnosticsWrite = installDiagnosticsRuntime();
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const validPlan = validSixSectionDirectorPlan();
    aiManagerMocks.textStream
      .mockResolvedValueOnce({ success: true, text: weakThreeBlockDirectorPlan() })
      .mockResolvedValueOnce({ success: true, text: validPlan });
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "script-draft-1",
          key: "scriptDraft",
          episodeId: "chapter-001",
          data: "第一场金水河码头，独孤剑尘救下小杂役。第二场悦来客栈，断剑显露。",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      novelChapters: [],
      scriptPlans: [],
      // D4 门禁(GREEN 起):规划动作前须有本章提取批次
      entityExtractions: [{ id: "ext-001", episodeId: "chapter-001", characters: [], scenes: [], props: [] }],
    });

    const { result } = renderHook(() =>
      useProductionPlanningActions({
        activeProjectId: "dao-project",
        productionEpisodeId: "chapter-001",
        manualCatalog: { visual: [] } as any,
        handleStageChange: vi.fn(),
        saveAgentWorkData,
        saveScriptPlan,
        saveSeriesBible: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-director-plan",
        targetStage: "storyboard",
      });
    });

    expect(aiManagerMocks.textStream).toHaveBeenCalledTimes(2);
    expect(String(aiManagerMocks.textStream.mock.calls[1]?.[0]?.messages?.[1]?.content)).toContain("结构修复任务");
    expect(saveAgentWorkData).toHaveBeenCalledTimes(1);
    expect(saveAgentWorkData).toHaveBeenCalledWith(
      "directorPlan",
      validPlan,
      "chapter-001",
      { sourceId: "chapter-001", revision: 1 },
    );
    expect(saveScriptPlan).toHaveBeenCalledTimes(1);
    expect(saveScriptPlan.mock.calls[0]?.[0]).toMatchObject({
      episodeId: "chapter-001",
      sceneIntents: expect.arrayContaining([
        expect.objectContaining({ sceneId: "Sc1" }),
        expect.objectContaining({ sceneId: "Sc2" }),
      ]),
    });
    expect(diagnosticsWrite.mock.calls.map((call) => call[0].message)).toEqual(
      expect.arrayContaining([
        "directorPlan.audit.first",
        "directorPlan.audit.repair",
        "directorPlan.writeback.saved",
      ]),
    );
    expect(diagnosticsWrite.mock.calls.find((call) => call[0].message === "directorPlan.audit.first")?.[0].context.audit.issueCodes).toContain(
      "legacy_three_block_format",
    );
  });

  it("stamps the chapter script fingerprint on the director plan at writeback (二期 R1)", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    installTextCompletionRuntime();
    installDiagnosticsRuntime();
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const scriptText = "第一场金水河码头，独孤剑尘救下小杂役。第二场悦来客栈，断剑显露。";
    aiManagerMocks.textStream.mockResolvedValue({ success: true, text: validSixSectionDirectorPlan() });
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "script-draft-fp",
          key: "scriptDraft",
          episodeId: "chapter-001",
          data: scriptText,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      novelChapters: [],
      scriptPlans: [],
      // D4 门禁(GREEN 起):规划动作前须有本章提取批次
      entityExtractions: [{ id: "ext-001", episodeId: "chapter-001", characters: [], scenes: [], props: [] }],
    });

    const { result } = renderHook(() =>
      useProductionPlanningActions({
        activeProjectId: "dao-project",
        productionEpisodeId: "chapter-001",
        manualCatalog: { visual: [] } as any,
        handleStageChange: vi.fn(),
        saveAgentWorkData,
        saveScriptPlan,
        saveSeriesBible: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-director-plan",
        targetStage: "storyboard",
        userInstruction: "本次只做第一章铺垫",
      });
    });

    expect(saveScriptPlan).toHaveBeenCalledTimes(1);
    const savedPlan = saveScriptPlan.mock.calls[0]?.[0];
    expect(savedPlan?.episodeId).toBe("chapter-001");
    // 锚=同提取源+同公式的当前剧本指纹;userInstruction 不进锚
    expect(savedPlan?.scriptFingerprint).toBe(
      scriptPlanSourceFingerprint(
        "chapter-001",
        resolveScriptTextForEpisode(useStudioStore.getState(), "chapter-001"),
      ),
    );
    expect(savedPlan?.scriptFingerprint).toBe(
      scriptPlanSourceFingerprint("chapter-001", scriptText),
    );
  });

  it("injects archive retrieval exactly once, appended after the resident bible block in director plan", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    installTextCompletionRuntime();
    installDiagnosticsRuntime();
    const saveAgentWorkData = vi.fn();
    aiManagerMocks.textStream.mockResolvedValue({ success: true, text: validSixSectionDirectorPlan() });
    const search = vi.fn(async () => ({
      success: true,
      hits: [
        {
          recordId: "structured:character:abc",
          kind: "character",
          title: "晏燎",
          sourcePath: "novel/chapters/chapter-001.md",
          anchor: "第1章",
          score: -1,
          snippet: "剑主，夜访道口镇",
        },
      ],
    }));
    const readText = vi.fn(async () => ({
      success: true,
      text: "# 原著圣经\n\n## 一句话主线\n晏燎创建万劫圣宗。\n\n## 主要人物\n- 晏燎：剑主\n",
    }));
    (window as any).projectFiles = { readText };
    (window as any).sourceMemory = {
      build: vi.fn(),
      search,
      status: vi.fn(),
      stageRecords: vi.fn(),
      commitBuild: vi.fn(),
    };
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "script-draft-1",
          key: "scriptDraft",
          episodeId: "chapter-001",
          data: "第一场金水河码头，独孤剑尘救下小杂役。第二场悦来客栈，断剑显露。",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      novelChapters: [],
      // D4 门禁(GREEN 起):规划动作前须有本章提取批次
      entityExtractions: [{ id: "ext-001", episodeId: "chapter-001", characters: [], scenes: [], props: [] }],
      scriptPlans: [],
      sourceBible: "# 原著圣经\n\n## 一句话主线\n晏燎创建万劫圣宗。\n\n## 主要人物\n- 晏燎：剑主\n",
    });

    const { result } = renderHook(() =>
      useProductionPlanningActions({
        activeProjectId: "dao-project",
        productionEpisodeId: "chapter-001",
        manualCatalog: { visual: [] } as any,
        handleStageChange: vi.fn(),
        saveAgentWorkData,
        saveScriptPlan: vi.fn(),
        saveSeriesBible: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-director-plan",
        targetStage: "storyboard",
      });
    });

    // 动作开始检索一次；不可用→零注入零阻断的模式在其它用例（无 sourceMemory 桥）隐式覆盖
    const nonLockReads = readText.mock.calls.filter((c: unknown[]) => !String((c[0] as { relativePath?: string } | undefined)?.relativePath ?? "").includes("storage-write-lock")).length;
    expect(nonLockReads).toBe(1); // D41 写锁读锁文件为合法旁路,不计入源记忆读取计数
    expect(search).toHaveBeenCalledTimes(1);
    const system = String(aiManagerMocks.textStream.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(system).toContain("原著圣经（最高优先级");
    expect(system.match(/## 原著档案检索/g)).toHaveLength(1);
    expect(system).toContain("晏燎（novel/chapters/chapter-001.md）");
    expect(system.indexOf("## 原著档案检索")).toBeGreaterThan(system.indexOf("原著圣经（最高优先级"));
  });

  it("blocks weak director-plan writeback when repair is still invalid", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    installTextCompletionRuntime();
    const diagnosticsWrite = installDiagnosticsRuntime();
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    aiManagerMocks.textStream
      .mockResolvedValueOnce({ success: true, text: weakThreeBlockDirectorPlan() })
      .mockResolvedValueOnce({ success: true, text: weakThreeBlockDirectorPlan() });
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "script-draft-1",
          key: "scriptDraft",
          episodeId: "chapter-001",
          data: "第一场金水河码头，独孤剑尘救下小杂役。第二场悦来客栈，断剑显露。",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      novelChapters: [],
      scriptPlans: [],
      // D4 门禁(GREEN 起):规划动作前须有本章提取批次
      entityExtractions: [{ id: "ext-001", episodeId: "chapter-001", characters: [], scenes: [], props: [] }],
    });

    const { result } = renderHook(() =>
      useProductionPlanningActions({
        activeProjectId: "dao-project",
        productionEpisodeId: "chapter-001",
        manualCatalog: { visual: [] } as any,
        handleStageChange: vi.fn(),
        saveAgentWorkData,
        saveScriptPlan,
        saveSeriesBible: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-director-plan",
        targetStage: "storyboard",
      });
    });

    expect(aiManagerMocks.textStream).toHaveBeenCalledTimes(2);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(saveScriptPlan).not.toHaveBeenCalled();
    expect(diagnosticsWrite.mock.calls.map((call) => call[0].message)).toEqual(
      expect.arrayContaining([
        "directorPlan.audit.first",
        "directorPlan.audit.repair",
        "directorPlan.writeback.blocked",
      ]),
    );
    const blocked = diagnosticsWrite.mock.calls.find(
      (call) => call[0].message === "directorPlan.writeback.blocked",
    )?.[0];
    expect(blocked?.context.phase).toBe("final_audit");
    expect(blocked?.context.audit.issueCodes).toContain("legacy_three_block_format");
  });

  it("passes parent asset images and existing flow ids into derivative generation tasks", () => {
    useCharacterLibraryStore.setState({
      characters: [
        {
          id: "char-parent",
          name: "独孤剑尘",
          description: "父角色",
          visualTraits: "",
          thumbnailUrl: "project-file://dao/workflow-images/assets/char-parent.png",
          views: [
            {
              viewType: "front",
              imageUrl: "project-file://dao/workflow-images/assets/char-parent-front.png",
              generatedAt: 1,
            },
          ],
          variations: [
            {
              id: "char-derived",
              name: "雨夜湿衣",
              visualPrompt: "雨夜湿衣提示词",
              imageWorkflowId: "flow-char-derived",
            },
          ],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      folders: [],
      currentFolderId: null,
      selectedCharacterId: null,
      generationStatus: "idle",
      generationError: null,
      generatingCharacterId: null,
    });
    useSceneStore.setState({
      scenes: [
        {
          id: "scene-parent",
          name: "道口镇",
          location: "道口镇",
          time: "夜",
          atmosphere: "雨夜",
          referenceImage: "project-file://dao/workflow-images/assets/scene-parent.png",
          projectId: "dao-project",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "scene-derived",
          name: "道口镇",
          location: "道口镇",
          time: "夜",
          atmosphere: "湿冷",
          parentSceneId: "scene-parent",
          viewpointName: "雨夜街口",
          visualPrompt: "雨夜街口提示词",
          imageWorkflowId: "flow-scene-derived",
          projectId: "dao-project",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      folders: [],
      currentFolderId: null,
      selectedSceneId: null,
      generationStatus: "idle",
      generationError: null,
      generatingSceneId: null,
      contactSheetTasks: {},
    });
    usePropsLibraryStore.setState({
      items: [
        {
          id: "prop-parent",
          name: "断剑",
          description: "父道具",
          imageUrl: "project-file://dao/workflow-images/assets/prop-parent.png",
          folderId: null,
          projectId: "dao-project",
          createdAt: 1,
        },
        {
          id: "prop-derived",
          name: "断剑",
          category: "雨夜湿剑",
          description: "雨夜状态",
          imageUrl: "",
          folderId: null,
          parentId: "prop-parent",
          visualPrompt: "雨夜湿剑提示词",
          imageWorkflowId: "flow-prop-derived",
          projectId: "dao-project",
          createdAt: 2,
        },
      ],
      folders: [],
      selectedFolderId: "all",
    });

    const tasks = collectDerivedAssetGenerationTasks(
      [
        { parentAssetId: "char-parent", state: "雨夜湿衣", reason: "雨夜镜头复用" },
        { parentAssetId: "scene-parent", state: "雨夜街口", reason: "雨夜镜头复用" },
        { parentAssetId: "prop-parent", state: "雨夜湿剑", reason: "特写复用" },
      ],
      (id) =>
        id === "char-parent"
          ? { kind: "character", id, name: id }
          : id === "scene-parent"
          ? { kind: "scene", id, name: id }
          : id === "prop-parent"
            ? { kind: "prop", id, name: id }
            : null,
      EXTENDED_VISUAL_MANUAL_SEED_ID,
      "dao-project",
    );

    expect(tasks.characterVariationTasks).toEqual([
      expect.objectContaining({
        characterId: "char-parent",
        variationId: "char-derived",
        referenceImages: [
          "project-file://dao/workflow-images/assets/char-parent.png",
          "project-file://dao/workflow-images/assets/char-parent-front.png",
        ],
        imageWorkflowId: "flow-char-derived",
      }),
    ]);
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("角色衍生资产");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("四视图");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("三视图");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("人像特写");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("正视图");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("侧视图");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("后视图");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("portrait closeup");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("character reference sheet");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("character turnaround");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("不要生成单张全身插画");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("禁止写实摄影");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("禁止3D写实渲染");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("低视觉噪点");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("denoised details");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("clear readable surfaces");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("smooth matte finish");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("controlled ink wash");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("浅净哑光平涂底");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("衣袍完整可穿");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("dirty/muddy texture");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("compression artifacts/jpeg artifacts");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("oversharpening halos");
    expect(tasks.characterVariationTasks[0]?.prompt).toContain("random stains");
    expect(tasks.storeTasks).toEqual([
      expect.objectContaining({
        assetId: "scene-derived",
        assetType: "scene",
        referenceImages: ["project-file://dao/workflow-images/assets/scene-parent.png"],
        imageWorkflowId: "flow-scene-derived",
      }),
      expect.objectContaining({
        assetId: "prop-derived",
        assetType: "prop",
        referenceImages: ["project-file://dao/workflow-images/assets/prop-parent.png"],
        imageWorkflowId: "flow-prop-derived",
      }),
    ]);
    expect(tasks.storeTasks[0]?.existingPrompt).not.toContain("三视图");
    expect(tasks.storeTasks[1]?.existingPrompt).not.toContain("三视图");
    expect(tasks.storeTasks[0]?.existingPrompt).not.toContain("四视图");
    expect(tasks.storeTasks[1]?.existingPrompt).not.toContain("四视图");
    expect(tasks.storeTasks[0]?.existingPrompt).not.toContain("character turnaround");
    expect(tasks.storeTasks[1]?.existingPrompt).not.toContain("character turnaround");
  });

  it("keeps storyboard image generation out of the outer production node action path", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useProductionPlanningActions.ts",
      ),
      "utf8",
    );

    expect(source).not.toContain("handleGenerateStoryboardImages");
    expect(source).not.toContain('action.id === "generate-storyboard-images"');
    expect(source).not.toContain("createStoryboardImageWorkflowGraph");
    expect(source).not.toContain("applyImageWorkflowResultToStoryboard");
  });

  it("does not generate or write back storyboard images from a legacy outer action id", async () => {
    const project = { id: "dao-project", name: "道劫", createdAt: 1, updatedAt: 1 };
    const handleStageChange = vi.fn();
    useProjectStore.setState({
      projects: [project],
      activeProjectId: project.id,
      activeProject: project,
    });
    useStudioStore.setState({
      materials: [],
      imageWorkflows: [],
      agentWorkData: [],
      workflowConfig: { visualManualId: "manual-1" },
      storyboards: [
        {
          id: "shot-1",
          episodeId: "episode-1",
          index: 1,
          trackKey: "track-1",
          trackId: "",
          duration: 4,
          prompt: "雨夜低机位推进",
          videoDesc: "独孤剑尘走进客栈",
          assetIds: [],
          state: "idle",
        },
      ],
    });
    (window as any).projectFiles = {
      readAsBase64: vi.fn(async (url: string) => ({
        success: true,
        base64: `data:image/png;base64,${url.split("/").pop()?.replace(".png", "").toUpperCase()}`,
      })),
      saveImage: vi.fn(async () => ({
        success: true,
        url: "project-file://dao-project/workflow-images/storyboards/episode-1/shot-001.png",
        size: 123,
      })),
    };
    (window as any).studioAssets = {
      add: vi.fn(),
      addImage: vi.fn(),
      saveMaterial: vi.fn(),
    };
    aiManagerMocks.generateImage.mockResolvedValue({
      url: "https://model.test/generated-shot.png",
    });

    const { result } = renderHook(() =>
      useProductionPlanningActions({
        activeProjectId: project.id,
        productionEpisodeId: "episode-1",
        manualCatalog: {
          visual: [],
        },
        handleStageChange,
        saveAgentWorkData: useStudioStore.getState().saveAgentWorkData,
        saveScriptPlan: vi.fn(),
        saveSeriesBible: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleProductionNodeAction({
        id: "generate-storyboard-images",
        targetStage: "storyboard",
        userInstruction: "保持角色和场景连续",
      });
    });

    expect(handleStageChange).toHaveBeenCalledWith("storyboard");
    expect(aiManagerMocks.generateImage).not.toHaveBeenCalled();
    expect(window.projectFiles?.saveImage).not.toHaveBeenCalled();
    expect(window.studioAssets?.add).not.toHaveBeenCalled();
    expect(window.studioAssets?.addImage).not.toHaveBeenCalled();
    expect(window.studioAssets?.saveMaterial).not.toHaveBeenCalled();
    const storyboard = useStudioStore.getState().storyboards.find((item) => item.id === "shot-1");
    expect(storyboard).toMatchObject({ state: "idle" });
    expect(storyboard?.mediaRef).toBeUndefined();
  });

  it("routes script asset management to extraction first and manual generation second", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const managementSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/ScriptAssetManagementTab.tsx",
      ),
      "utf8",
    );
    const moduleSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/ScriptAssetGenerationTab.tsx",
      ),
      "utf8",
    );
    const assetsStart = indexSource.indexOf('value="assets"');
    const assetsEnd = indexSource.indexOf('<TabsContent\n              value="storyboard"');
    const assetsTabSource = indexSource.slice(assetsStart, assetsEnd);

    expect(indexSource).toContain("ScriptAssetManagementTab");
    expect(indexSource).not.toContain('TabsContent value="generation"');
    expect(assetsTabSource).toContain("<ScriptAssetManagementTab");
    expect(assetsTabSource).not.toContain("<ScriptAssetGenerationTab");
    expect(managementSource).toContain("<AssetsTab");
    expect(managementSource).toContain("<ScriptAssetGenerationTab");
    expect(managementSource.indexOf("<AssetsTab")).toBeLessThan(
      managementSource.indexOf("<ScriptAssetGenerationTab"),
    );
    expect(moduleSource).toContain("资产生成");
    expect(moduleSource).toContain("角色");
    expect(moduleSource).toContain("场景");
    expect(moduleSource).toContain("道具");
    expect(moduleSource).toContain("参考音频");
    expect(moduleSource).toContain("自动分配音频");
    expect(moduleSource).not.toContain("全部润色提示词");
    expect(moduleSource).not.toContain("生成图片 (");
    expect(moduleSource).not.toContain("缺少{typeLabel(activeType)}资产");
    expect(moduleSource).toContain("useScriptAssetGenerationActions");
    expect(moduleSource).not.toContain("batchGenerateAssets");
    expect(moduleSource).not.toContain("polishAssetsAndUpdateStore");
    expect(moduleSource).not.toContain("onClick={handleGenerateImages}");
    expect(moduleSource).toContain('from "./ScriptAssetGenerationRow"');
    expect(moduleSource).toContain('from "./script-asset-generation-model"');
    expect(moduleSource).toContain('from "./useScriptAssetGenerationData"');
    expect(moduleSource).toContain('from "./useScriptAssetGenerationActions"');
    expect(moduleSource).toContain("handleAutoAssignAudio");
    expect(moduleSource).not.toContain("function AssetGenerationRow");
    expect(moduleSource).not.toContain("function summarizeRows");
    expect(moduleSource).not.toContain("function getRowImage");
    expect(moduleSource).not.toContain("生成视频预览");
    expect(moduleSource).not.toContain("运行导演计划");
    expect(moduleSource).not.toContain("锁定剧集圣经");
    expect(assetsTabSource).not.toContain("runDirectorPlan");
    expect(assetsTabSource).not.toContain("buildSeriesBible");
    expect(moduleSource).not.toContain("RoleVoiceAssignDialog");
    // 1120 详情独立页:行点击改经 detail-view store 跨 tab 下钻(旧详情弹窗退役)
    expect(moduleSource).not.toContain("StudioAssetDetailDialog");
    expect(moduleSource).toContain("useAssetDetailViewStore");
    expect(moduleSource).toContain("openFromScriptTab");
  });

  it("renders extraction and generation in one script asset management stage", () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: { "default-project": { bindings: {}, voiceLines: {} } },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: "char-1",
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [{ sceneId: "scene-1", name: "道口镇" }],
          props: [{ assetId: "prop-1", name: "断剑" }],
        },
      ],
    });

    render(
      <ScriptAssetManagementTab
        novelChapters={[
          {
            id: "chapter-001",
            index: 1,
            title: "第一章",
            sourceText: "原文",
            importedAt: 1,
          },
        ]}
        agentWorkData={[
          {
            id: "work-script",
            key: "scriptDraft",
            episodeId: "chapter-001",
            data: "第一章剧本",
            createdAt: 1,
            updatedAt: 1,
          },
        ]}
        entityExtractions={[
          {
            id: "extract-1",
            episodeId: "chapter-001",
            characters: [
              {
                characterId: "char-1",
                name: "独孤剑尘",
                aliases: [],
                note: "性别：男。年龄：青年。冷静克制。",
              },
            ],
            scenes: [{ sceneId: "scene-1", name: "道口镇" }],
            props: [{ assetId: "prop-1", name: "断剑" }],
          },
        ]}
        extractAssets={vi.fn()}
        updateExtraction={vi.fn()}
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    expect(screen.getByText("资产提取")).toBeTruthy();
    expect(screen.getByText("资产生成")).toBeTruthy();
    expect(screen.getAllByText("独孤剑尘").length).toBeGreaterThan(0);
    expect(screen.getByText("参考音频 0/1")).toBeTruthy();
    expect(screen.getByRole("button", { name: /自动分配音频/ })).toBeTruthy();
  });

  it("refreshes extraction chip colors on asset-library events without preloading on render", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: "char-1", name: "独孤剑尘", aliases: [], note: "冷静克制" },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    // 资产中心:角色条目先「已有但无图」,生成保存后带主图
    const listMock = vi.fn(async ({ type }: { type: string }) => ({
      items:
        type === "role"
          ? [{ name: "独孤剑尘", description: "冷静克制", filePath: "" }]
          : [],
    }));
    (window as any).studioAssets = { list: listMock };

    render(
      <ScriptAssetManagementTab
        novelChapters={[
          {
            id: "chapter-001",
            index: 1,
            title: "第一章",
            sourceText: "原文",
            importedAt: 1,
          },
        ]}
        agentWorkData={[
          {
            id: "work-script",
            key: "scriptDraft",
            episodeId: "chapter-001",
            data: "第一章剧本",
            createdAt: 1,
            updatedAt: 1,
          },
        ]}
        entityExtractions={useStudioStore.getState().entityExtractions}
        extractAssets={vi.fn()}
        updateExtraction={vi.fn()}
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    // 契约:渲染提取视图不初始化独立资产库——本地库无此角色 → 红(未制作)
    await screen.findByTitle("资产库中不存在，请先创建");
    expect(listMock).not.toHaveBeenCalled();

    // 用户点「重新识别」→ asset:rematch → 提取区拉资产中心:已有但无图 → 黄
    await act(async () => {
      eventBus.emit("asset:rematch");
    });
    const yellowChip = await screen.findByTitle("资产库已有，尚未生成图片");
    expect(yellowChip.textContent).toContain("独孤剑尘");

    // 详情弹窗生成保存 → asset:updated → 重拉,条目带主图 → 绿(已制作)
    listMock.mockImplementation(async ({ type }: { type: string }) => ({
      items:
        type === "role"
          ? [{ name: "独孤剑尘", description: "冷静克制", filePath: "role/1.png" }]
          : [],
    }));
    await act(async () => {
      eventBus.emit("asset:updated", { id: "asset-1", type: "role" });
    });
    const greenChip = await screen.findByTitle("已制作");
    expect(greenChip.textContent).toContain("独孤剑尘");
    expect(screen.queryByTitle("资产库已有，尚未生成图片")).toBeNull();
  });

  it("renders extracted script assets from the split AssetsTab module", async () => {
    render(
      <AssetsTab
        novelChapters={[
          {
            id: "chapter-001",
            index: 1,
            title: "第一章",
            sourceText: "原文",
            importedAt: 1,
          },
        ]}
        agentWorkData={[
          {
            id: "work-script",
            key: "scriptDraft",
            episodeId: "chapter-001",
            data: "# 道劫 EP01\n\n## 剧情梗概\n\n镜头1：码头晨雾。\n晏燎：断剑归元。",
            createdAt: 1,
            updatedAt: 1,
          },
        ]}
        entityExtractions={[
          {
            id: "extract-1",
            episodeId: "chapter-001",
            characters: [{ characterId: "char-1", name: "独孤剑尘", aliases: [] }],
            scenes: [{ sceneId: "scene-1", name: "道口镇" }],
            props: [{ assetId: "prop-1", name: "断剑" }],
          },
        ]}
        extractAssets={vi.fn()}
        updateExtraction={vi.fn()}
      />,
    );

    expect(screen.getByText("角色")).toBeTruthy();  // 1010 布局改版:标签去冒号独立成列
    expect(screen.getByText("场景")).toBeTruthy();
    expect(screen.getByText("道具")).toBeTruthy();
    expect(screen.getByText("独孤剑尘")).toBeTruthy();
    expect(screen.getByText("道口镇")).toBeTruthy();
    expect(screen.getByText("断剑")).toBeTruthy();
    expect(screen.getByText("剧本内容")).toBeTruthy();

    // 剧本弹窗:近全屏 + Markdown 渲染(# 行成 h1 标题,非字面井号文本)
    fireEvent.click(screen.getByText("剧本内容"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "道劫 EP01" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "剧情梗概" })).toBeTruthy();
    // 段内单换行须保留(镜头行/台词行连续单行是剧本格式契约,合并即变一坨)
    const paragraph = screen.getByText(/码头晨雾/);
    expect(paragraph.textContent).toContain("镜头1：码头晨雾。\n晏燎：断剑归元。");
  });

  it("does not initialize the independent asset library while rendering workflow extraction assets", async () => {
    const list = vi.fn(async () => ({ items: [] }));
    (window as any).studioAssets = { list };

    render(
      <AssetsTab
        novelChapters={[]}
        agentWorkData={[]}
        entityExtractions={[
          {
            id: "extract-1",
            episodeId: "chapter-001",
            characters: [{ characterId: "char-1", name: "独孤剑尘", aliases: [] }],
            scenes: [{ sceneId: "scene-1", name: "道口镇" }],
            props: [{ assetId: "prop-1", name: "断剑" }],
          },
        ]}
        extractAssets={vi.fn()}
        updateExtraction={vi.fn()}
      />,
    );

    await Promise.resolve();
    expect(list).not.toHaveBeenCalled();
  });

  it("allows explicit asset-library management mode to list asset center records", async () => {
    const list = vi.fn(async () => ({ items: [] }));
    (window as any).studioAssets = { list };

    render(
      <AssetsTab
        mode="manage"
        novelChapters={[]}
        agentWorkData={[]}
        entityExtractions={[]}
        extractAssets={vi.fn()}
        updateExtraction={vi.fn()}
      />,
    );

    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    expect(list).toHaveBeenCalledWith({ type: "role", limit: 99999 });
    expect(list).toHaveBeenCalledWith({ type: "scene", limit: 99999 });
    expect(list).toHaveBeenCalledWith({ type: "tool", limit: 99999 });
  });

  it("renders script asset generation voice actions inside the asset management stage", () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: { "default-project": { bindings: {}, voiceLines: {} } },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: "char-1",
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    expect(screen.getByText("资产生成")).toBeTruthy();
    expect(screen.getByText("参考音频 0/1")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /自动分配音频/ }),
    ).toBeTruthy();
    const unassignedBadge = screen.getByText("未分配音色");
    expect(unassignedBadge).toBeTruthy();
    expect(unassignedBadge.className).toContain("border-destructive");
    expect(screen.queryByText("未分配")).toBeNull();
    expect(screen.queryByRole("button", { name: /^分配音频$/ })).toBeNull();
  });

  it("prompts when extracted scene and prop rows are missing asset-library records", () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: { "default-project": { bindings: {}, voiceLines: {} } },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [{ sceneId: "scene-1", name: "道口镇" }],
          props: [{ assetId: "prop-1", name: "断剑" }],
        },
      ],
    });

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    expect(screen.getByText((_, element) => element?.textContent === "缺少场景资产")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /道具/ }));
    expect(screen.getByText((_, element) => element?.textContent === "缺少道具资产")).toBeTruthy();
  });

  it("keeps workflow asset generation project-scoped instead of auto-matching the independent asset library", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: { "default-project": { bindings: {}, voiceLines: {} } },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [{ sceneId: "scene-1", name: "悦来客栈" }],
          props: [{ assetId: "prop-1", name: "绿锈铜钱" }],
        },
      ],
    });
    const batchMatch = vi.fn(async () => []);
    (window as any).studioAssets = { batchMatch };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    expect(await screen.findByText((_, element) => element?.textContent === "缺少场景资产")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /道具/ }));
    expect(await screen.findByText((_, element) => element?.textContent === "缺少道具资产")).toBeTruthy();
    // 2026-08-22 契约更新:挂载时对全部实体行静默重跑一次资产库匹配(无匹配仍显示缺少资产)
    expect(batchMatch).toHaveBeenCalledWith({ type: "scene", names: ["悦来客栈"] });
    expect(batchMatch).toHaveBeenCalledWith({ type: "tool", names: ["绿锈铜钱"] });
  });

  it("refreshes row bindings when the asset detail dialog closes", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useTtsStore.setState({ activeProjectId: undefined, projects: {}, voiceProfiles: {} });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    const charId = useCharacterLibraryStore.getState().addCharacter({
      name: "管事",
      description: "塾馆管事",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: charId, name: "管事", aliases: [], note: "塾馆管事" },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const batchMatch = vi.fn(async () => [
      { name: "管事", asset: { id: "asset-lib-g", name: "李先生;管事", type: "role", thumbnailUrl: "file:///role/g.png" } },
    ]);
    (window as any).studioAssets = { batchMatch };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    // 挂载时第一次匹配
    await waitFor(() => expect(screen.getByText("资产库已存在")).toBeTruthy());
    expect(batchMatch).toHaveBeenCalledTimes(1);

    // 打开行详情再关闭 → 行绑定按库内最新状态重算(详情里的修改即时反映)
    // 1120 独立页:行点击经 store 跨 tab 下钻,关闭=返回钮(closedAt 推动本 Tab 订阅静默重跑)
    fireEvent.click(screen.getByText("管事"));
    await waitFor(() => expect(useAssetDetailViewStore.getState().target).toBeTruthy());
    renderDetailViewFromStore();
    fireEvent.click(screen.getByRole("button", { name: "返回列表" }));
    await waitFor(() => expect(batchMatch).toHaveBeenCalledTimes(2));
  });

  it("dual-binds one voice to every alias-linked character of a shared asset (李先生;管事 拆开都接住)", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useTtsStore.setState({ activeProjectId: undefined, projects: {}, voiceProfiles: {} });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: { id: "default-project", name: "漫影工作室项目", createdAt: 1, updatedAt: 1 },
    });
    const mrLiId = useCharacterLibraryStore.getState().addCharacter({
      name: "李先生",
      description: "塾馆教书先生",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    const managerId = useCharacterLibraryStore.getState().addCharacter({
      name: "管事",
      description: "塾馆管事",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [{
        id: "extract-1", episodeId: "chapter-001",
        characters: [
          { characterId: mrLiId, name: "李先生", aliases: [], note: "先生" },
          { characterId: managerId, name: "管事", aliases: [], note: "管事" },
        ],
        scenes: [], props: [],
      }],
    });
    const sharedAsset = { id: "asset-lib-shared", name: "李先生;管事", type: "role" };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async ({ type }: { type: string }) =>
        type === "role"
          ? [
              { name: "李先生", asset: sharedAsset },
              { name: "管事", asset: sharedAsset },
            ]
          : []),
      getByName: vi.fn(async () => sharedAsset),
      list: vi.fn(async ({ type }: { type: string }) =>
        type === "audio"
          ? { items: [{ id: "audio-1", name: "共享样本", type: "audio", filePath: "/tmp/shared.wav" }] }
          : { items: [] }),
    };
    (window as any).projectFiles = { getAbsolutePath: vi.fn(async () => "/tmp/x.png") };

    render(
      <ScriptAssetGenerationTab productionEpisodeId="chapter-001" scriptPlanCount={0} hasSeriesBible={false} />,
    );

    // 从「管事」行打开共享资产详情并分配音色
    await waitFor(() => expect(screen.getAllByText("资产库已存在").length).toBeGreaterThanOrEqual(2));
    fireEvent.click(screen.getByText("管事"));
    // 1120 独立页:手挂详情视图(行点击已落 target),linkedSpeakerIds 由视图按
    // 资产名别名解析(李先生;管事 拆开两键都接住)
    await waitFor(() => expect(useAssetDetailViewStore.getState().target).toBeTruthy());
    renderDetailViewFromStore();
    await waitFor(() => expect(screen.getByText(/尚未分配音色|更换音色/)).toBeTruthy());
    fireEvent.click(screen.getByText(/尚未分配音色|更换音色/));
    await waitFor(() => expect(screen.getByText("共享样本")).toBeTruthy());
    fireEvent.click(screen.getByText("共享样本"));
    fireEvent.click(screen.getByRole("button", { name: /确认分配/ }));

    const bindings = useTtsStore.getState().projects["default-project"]?.bindings ?? {};
    await waitFor(() => expect(bindings["character:asset-lib-shared"]).toBeTruthy());
    // 拆开的两个角色键 + 资产键 三键同一 profile
    expect(bindings[`character:${mrLiId}`]?.profileId).toBe(bindings["character:asset-lib-shared"]!.profileId);
    expect(bindings[`character:${managerId}`]?.profileId).toBe(bindings["character:asset-lib-shared"]!.profileId);
  });

  it("prefers the asset-library (detail page) binding over the workflow-key binding", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useTtsStore.setState({ activeProjectId: undefined, projects: {}, voiceProfiles: {} });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: { id: "default-project", name: "漫影工作室项目", createdAt: 1, updatedAt: 1 },
    });
    const charId = useCharacterLibraryStore.getState().addCharacter({
      name: "独孤剑尘",
      description: "剑主",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: {
        "default-project": {
          bindings: {
            // 工作流键=自动分配的旧 profile;资产库键=详情页换绑的新 profile
            [`character:${charId}`]: { speakerId: `character:${charId}`, profileId: "profile-auto-old", defaultEngine: "qwen", defaultModelSize: "1.7B" },
            "character:asset-lib-dugu": { speakerId: "character:asset-lib-dugu", profileId: "profile-detail-new", defaultEngine: "qwen", defaultModelSize: "1.7B" },
          },
          voiceLines: {},
        },
      },
      voiceProfiles: {
        "profile-auto-old": { id: "profile-auto-old", name: "音色·自动分配", type: "reference", language: "zh", defaultEngine: "qwen", defaultModelSize: "1.7B", referenceAudioPath: "/tmp/old.wav", referenceText: "旧", createdAt: 1, updatedAt: 1 },
        "profile-detail-new": { id: "profile-detail-new", name: "音色·详情页新绑", type: "reference", language: "zh", defaultEngine: "qwen", defaultModelSize: "1.7B", referenceAudioPath: "/tmp/new.wav", referenceText: "新", createdAt: 1, updatedAt: 1 },
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [{
        id: "extract-1", episodeId: "chapter-001",
        characters: [{ characterId: charId, name: "独孤剑尘", aliases: [], note: "剑主" }],
        scenes: [], props: [],
      }],
    });
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => [
        { name: "独孤剑尘", asset: { id: "asset-lib-dugu", name: "独孤剑尘", type: "role" } },
      ]),
    };

    render(
      <ScriptAssetGenerationTab productionEpisodeId="chapter-001" scriptPlanCount={0} hasSeriesBible={false} />,
    );

    await waitFor(() => expect(screen.getByText("资产库已存在")).toBeTruthy());
    // 资产库键(详情页)优先:行试听/徽章取新 profile —— 通过预览按钮的 profileId 属性验证
    await waitFor(() => {
      const btn = document.querySelector("[data-profile-id]");
      expect(btn?.getAttribute("data-profile-id")).toBe("profile-detail-new");
    });
  });

  it("shows voice assigned via the asset-library key through the read-side fallback", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useTtsStore.setState({ activeProjectId: undefined, projects: {}, voiceProfiles: {} });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    const charId = useCharacterLibraryStore.getState().addCharacter({
      name: "管事",
      description: "塾馆管事",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: {
        "default-project": {
          // 只有资产库键有绑定(资产页/角色详情分配),角色库键为空
          bindings: {
            "character:asset-lib-guanshi": {
              speakerId: "character:asset-lib-guanshi",
              profileId: "profile-asset-side",
              defaultEngine: "qwen",
              defaultModelSize: "1.7B",
            },
          },
          voiceLines: {},
        },
      },
      voiceProfiles: {
        "profile-asset-side": {
          id: "profile-asset-side",
          name: "音色·管事·资产页",
          type: "reference",
          language: "zh",
          defaultEngine: "qwen",
          defaultModelSize: "1.7B",
          referenceAudioPath: "/tmp/voice.wav",
          referenceText: "试音",
          createdAt: 1,
          updatedAt: 1,
        },
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: charId, name: "管事", aliases: [], note: "塾馆管事" },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const libAsset = { id: "asset-lib-guanshi", name: "李先生;管事", type: "role" };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => [{ name: "管事", asset: libAsset }]),
    };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    // 行绑上资产库条目后,读取侧回退应认出资产库键的配音 → 参考音频 而非 未分配音色
    await waitFor(() => expect(screen.getByText("参考音频 1/1")).toBeTruthy());
    expect(screen.queryByText("未分配音色")).toBeNull();
  });

  it("dual-binds voice to workflow and asset-library speaker keys when assigned from a character row detail", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useTtsStore.setState({ activeProjectId: undefined, projects: {}, voiceProfiles: {} });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    const charId = useCharacterLibraryStore.getState().addCharacter({
      name: "管事",
      description: "塾馆管事",
      visualTraits: "",
      projectId: "default-project",
      views: [],
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: charId, name: "管事", aliases: [], note: "塾馆管事" },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const libAsset = {
      id: "asset-lib-guanshi",
      name: "李先生;管事",
      type: "role",
      thumbnailUrl: "file:///role/guanshi.png",
    };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => [{ name: "管事", asset: libAsset }]),
      getByName: vi.fn(async () => libAsset),
      list: vi.fn(async ({ type }: { type: string }) =>
        type === "audio"
          ? {
              items: [
                { id: "audio-1", name: "管事样本", type: "audio", filePath: "/tmp/guanshi.wav" },
              ],
            }
          : { items: [] },
      ),
    };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    // 挂载静默匹配后行已绑资产库;点行打开详情
    await waitFor(() => expect(screen.getByText("资产库已存在")).toBeTruthy());
    fireEvent.click(screen.getByText("管事"));
    // 1120 独立页:手挂详情视图(行点击已落 target),音色分配双写链随视图
    await waitFor(() => expect(useAssetDetailViewStore.getState().target).toBeTruthy());
    renderDetailViewFromStore();
    await waitFor(() => expect(screen.getByText(/尚未分配音色/)).toBeTruthy());
    fireEvent.click(screen.getByText(/尚未分配音色/));
    // 分配对话框:选音频 → 确认分配
    await waitFor(() => expect(screen.getByText("管事样本")).toBeTruthy());
    fireEvent.click(screen.getByText("管事样本"));
    fireEvent.click(screen.getByRole("button", { name: /确认分配/ }));

    const bindings = useTtsStore.getState().projects["default-project"]?.bindings ?? {};
    const workflowKey = `character:${charId}`;
    const assetKey = "character:asset-lib-guanshi";
    // 双写桥:两把 speaker 键指向同一 profile,工作流试听与角色详情一致
    await waitFor(() => expect(bindings[workflowKey]).toBeTruthy());
    expect(bindings[assetKey]).toBeTruthy();
    expect(bindings[workflowKey]!.profileId).toBe(bindings[assetKey]!.profileId);
  });

  it("stores generated project-file images into the asset library with a resolved source file", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    const charId = useCharacterLibraryStore.getState().addCharacter({
      name: "铁山",
      description: "断去一臂的贫苦汉子",
      visualTraits: "男性角色四视图",
      projectId: "default-project",
      views: [],
    });
    useCharacterLibraryStore.getState().updateCharacter(charId, {
      thumbnailUrl: "project-file://default-project/workflow-images/assets/character/tieshan.png",
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: charId, name: "铁山", aliases: [], note: "断去一臂的贫苦汉子" },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const add = vi.fn(async () => ({
      id: "asset-lib-tieshan",
      name: "铁山",
      type: "role",
      thumbnailUrl: "file:///assets/files/role/tieshan.png",
    }));
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => []),
      getByName: vi.fn(async () => null),
      add,
    };
    (window as any).projectFiles = {
      getAbsolutePath: vi.fn(async () => "/tmp/mystudio-tieshan.png"),
    };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /放入资产库/ }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    // project-file:// 生图产物须解析为绝对路径随 payload 入库(此前缺失导致资产无图)
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "role",
        name: "铁山",
        sourceFilePath: "/tmp/mystudio-tieshan.png",
      }),
    );
    // 入库成功后行绑定资产库,徽章即时翻转
    await waitFor(() => expect(screen.getByText("资产库已存在")).toBeTruthy());
  });

  it("refreshes asset-library matches for entity rows via the re-match button", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: "char-1",
              name: "管事",
              aliases: [],
              note: "金水塾馆管事，执竹筹发粥。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const batchMatch = vi.fn(async ({ type }: { type: string }) =>
      type === "role"
        ? [
            {
              name: "管事",
              asset: {
                id: "asset-lib-1",
                name: "李先生;管事",
                type: "role",
                thumbnailUrl: "file:///role/guanshi.png",
              },
            },
          ]
        : []);
    (window as any).studioAssets = { batchMatch };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    // 初始未绑资产库:无任何行显示已就绪
    expect(screen.queryByText("已就绪")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /重新识别/ }));
    expect(
      await waitFor(() => expect(batchMatch).toHaveBeenCalledWith({ type: "role", names: ["管事"] })),
    ).toBeTruthy();
    // 资产库手动改名(李先生;管事)后,重新识别应把行绑到匹配资产 → 徽章变「资产库已存在」
    await waitFor(() => expect(screen.getByText("资产库已存在")).toBeTruthy());
    expect(screen.queryByText("缺少角色资产")).toBeNull();
  });

  it("shows a store-in-asset-library action only when the script asset is missing from the asset library", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useSceneStore.setState({
      scenes: [
        {
          id: "scene-local-1",
          name: "道口镇",
          location: "道口镇",
          time: "",
          atmosphere: "小镇街巷",
          visualPrompt: "小镇街巷视觉提示词",
          referenceImage: "local-image://scenes/daokou.png",
          projectId: "default-project",
          status: "linked",
          linkedEpisodeId: "chapter-001",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      folders: [],
      currentFolderId: null,
      selectedSceneId: null,
      generationStatus: "idle",
      generationError: null,
      generatingSceneId: null,
      contactSheetTasks: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [{ sceneId: "scene-local-1", name: "道口镇", note: "小镇街巷" }],
          props: [],
        },
      ],
    });
    const add = vi.fn(async () => ({
      id: "asset-scene-created",
      source: "manying-local",
      type: "scene",
      name: "道口镇",
      description: "道口镇",
      prompt: "小镇街巷视觉提示词",
      filePath: "scene/daokou.png",
    }));
    (window as any).imageStorage = {
      getAbsolutePath: vi.fn(async () => "/tmp/daokou.png"),
    };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => []),
      getByName: vi.fn(async () => null),
      add,
    };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    const storeButton = await screen.findByRole("button", { name: "放入资产库" });
    fireEvent.click(storeButton);

    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({
        type: "scene",
        name: "道口镇",
        sourceFilePath: "/tmp/daokou.png",
        description: "道口镇",
        prompt: "小镇街巷视觉提示词",
        setting: "小镇街巷",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "放入资产库" })).toBeNull(),
    );
    expect(screen.getByText("资产库已存在")).toBeTruthy();
  });

  it("keeps instant generation project-scoped instead of auto-storing in the asset library", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [{ sceneId: "scene-extracted-1", name: "废弃祠堂", note: "破败祠堂" }],
          props: [],
        },
      ],
    });
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => []),
      getByName: vi.fn(async () => null),
      add: vi.fn(async () => ({
        id: "asset-scene-created",
        source: "manying-local",
        type: "scene",
        name: "废弃祠堂",
        description: "破败祠堂",
      })),
    };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    expect(await screen.findByText((_, element) => element?.textContent === "缺少场景资产")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "放入资产库" }));

    await waitFor(() =>
      expect(screen.queryByText((_, element) => element?.textContent === "缺少场景资产")).toBeNull(),
    );
    expect(screen.getByText("资产库已存在")).toBeTruthy();
  });

  it("generates a missing extracted scene with a real local scene id before storing it in the asset library", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [
            {
              sceneId: "scene-extracted-1",
              name: "悦来客栈斗室",
              note: "昏暗狭窄的客栈斗室",
            },
          ],
          props: [],
        },
      ],
    });
    (window as any).imageStorage = {
      getAbsolutePath: vi.fn(async () => "/tmp/yuelai.png"),
    };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => []),
      getByName: vi.fn(async () => null),
      add: vi.fn(async () => ({
        id: "asset-scene-created",
        source: "manying-local",
        type: "scene",
        name: "悦来客栈斗室",
        description: "悦来客栈斗室",
        filePath: "scene/yuelai.png",
      })),
    };
    assetOrchestratorMocks.generateAsset.mockImplementation(async (task) => {
      useSceneStore.getState().updateScene(task.assetId, {
        visualPrompt: "悦来客栈斗室视觉提示词",
        promptState: "ready",
        referenceImage: "local-image://scenes/yuelai.png",
      });
      return {
        phase: "done",
        imageLocalPath: "local-image://scenes/yuelai.png",
      };
    });

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    fireEvent.click(await screen.findByRole("button", { name: "打开资产 悦来客栈斗室" }));
    expect(await screen.findByText("资产未找到")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "立即生成" }));

    // 确认后弹窗立即收起、生成转后台:不得用模态弹窗等生成结束(并发生图时的"卡死"修复)
    await waitFor(() => expect(screen.queryByText("资产未找到")).toBeNull());
    await waitFor(() => expect(assetOrchestratorMocks.generateAsset).toHaveBeenCalled());
    const createdScene = useSceneStore
      .getState()
      .scenes.find((scene) => scene.name === "悦来客栈斗室");
    expect(createdScene).toBeTruthy();
    expect(assetOrchestratorMocks.generateAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        assetId: createdScene?.id,
        assetType: "scene",
        projectId: "default-project",
        name: "悦来客栈斗室",
        description: "昏暗狭窄的客栈斗室",
        visualManualId: "manual-1",
      }),
      expect.any(Function),
    );
    expect((window as any).studioAssets.add).not.toHaveBeenCalled();
    expect(screen.queryByText("资产库已存在")).toBeNull();
  });

  it("keeps the app usable while single-asset generation is in flight and blocks duplicate submissions", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useSceneStore.getState().reset();
    usePropsLibraryStore.setState({
      items: [],
      folders: [],
      selectedFolderId: "all",
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [],
          scenes: [
            {
              sceneId: "scene-extracted-1",
              name: "悦来客栈斗室",
              note: "昏暗狭窄的客栈斗室",
            },
          ],
          props: [],
        },
      ],
    });
    (window as any).imageStorage = {
      getAbsolutePath: vi.fn(async () => "/tmp/yuelai.png"),
    };
    (window as any).studioAssets = {
      batchMatch: vi.fn(async () => []),
      getByName: vi.fn(async () => null),
      add: vi.fn(async () => null),
    };
    // 模拟"其他 AI 正在生图"的慢通道:generateAsset 挂起不返回
    let resolveGeneration: ((value: { phase: "done"; imageLocalPath: string }) => void) | undefined;
    assetOrchestratorMocks.generateAsset.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveGeneration = resolve;
        }),
    );

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /场景/ }));
    fireEvent.click(await screen.findByRole("button", { name: "打开资产 悦来客栈斗室" }));
    expect(await screen.findByText("资产未找到")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "立即生成" }));

    // 弹窗立即关闭,界面不再被模态锁死
    await waitFor(() => expect(screen.queryByText("资产未找到")).toBeNull());
    await waitFor(() => expect(assetOrchestratorMocks.generateAsset).toHaveBeenCalledTimes(1));

    // 生成仍在后台进行时再点同一行:守卫在查询资产库之前拦截——不弹「资产未找到」确认框,也不重复提交生成
    fireEvent.click(screen.getByRole("button", { name: "打开资产 悦来客栈斗室" }));
    // flush 微任务回合:若守卫失效,getByName 会在这一回合被第二次调用、确认框随后弹出
    await act(async () => {
      await Promise.resolve();
    });
    expect((window as any).studioAssets.getByName).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("资产未找到")).toBeNull();
    expect(assetOrchestratorMocks.generateAsset).toHaveBeenCalledTimes(1);

    // 后台生成完成后守卫解除(不重复、不残留)
    await act(async () => {
      resolveGeneration?.({ phase: "done", imageLocalPath: "local-image://scenes/yuelai.png" });
      await Promise.resolve();
    });
  });

  it("does not auto-resolve role voice bindings through independent asset-library ids", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    const localCharacterId = useCharacterLibraryStore.getState().addCharacter({
      name: "独孤剑尘",
      description: "冷静克制",
      visualTraits: "",
      views: [],
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: {
        "default-project": {
          bindings: {
            "character:asset-role-1": {
              speakerId: "character:asset-role-1",
              profileId: "voice-profile-asset",
              defaultEngine: "qwen",
              defaultModelSize: "1.7B",
            },
          },
          voiceLines: {},
        },
      },
      voiceProfiles: {
        "voice-profile-asset": {
          id: "voice-profile-asset",
          name: "音色·独孤剑尘",
          type: "reference",
          language: "zh",
          defaultEngine: "qwen",
          defaultModelSize: "1.7B",
          referenceAudioPath: "/tmp/voice.wav",
          referenceText: "风雪已经等了你三年。",
          createdAt: 1,
          updatedAt: 1,
        },
      },
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: localCharacterId,
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const batchMatch = vi.fn(async () => []);
    (window as any).studioAssets = { batchMatch };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    expect(await screen.findByText("未分配音色")).toBeTruthy();
    expect(screen.queryByText("参考音频")).toBeNull();
    // 挂载静默匹配(2026-08-22):语音绑定结论不受影响——独立资产库条目不参与角色语音解析
    expect(batchMatch).toHaveBeenCalledWith({ type: "role", names: ["独孤剑尘"] });
  });

  it("does not mark independent asset-library role id bindings as workflow voice errors", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    const localCharacterId = useCharacterLibraryStore.getState().addCharacter({
      name: "独孤剑尘",
      description: "冷静克制",
      visualTraits: "",
      views: [],
    });
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: {
        "default-project": {
          bindings: {
            "character:asset-role-1": {
              speakerId: "character:asset-role-1",
              profileId: "missing-profile",
              defaultEngine: "qwen",
              defaultModelSize: "1.7B",
            },
          },
          voiceLines: {},
        },
      },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: localCharacterId,
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });
    const batchMatch = vi.fn(async () => []);
    (window as any).studioAssets = { batchMatch };

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    expect(await screen.findByText("未分配音色")).toBeTruthy();
    expect(screen.queryByText("音色异常")).toBeNull();
    expect(screen.queryByRole("button", { name: /试听音色/ })).toBeNull();
    // 挂载静默匹配(2026-08-22):资产库 role id 绑定不产生工作流语音误报
    expect(batchMatch).toHaveBeenCalledWith({ type: "role", names: ["独孤剑尘"] });
  });

  it("keeps voice badges stable when the active TTS project has not been created yet", async () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    const localCharacterId = useCharacterLibraryStore.getState().addCharacter({
      name: "独孤剑尘",
      description: "冷静克制",
      visualTraits: "",
      views: [],
    });
    useProjectStore.setState({
      activeProjectId: "daojie-project",
      activeProject: {
        id: "daojie-project",
        name: "道劫",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "daojie-project",
      projects: {},
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: localCharacterId,
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    expect(await screen.findByText("未分配音色")).toBeTruthy();
  });

  it("distinguishes a broken voice binding from an unassigned voice", () => {
    useStudioStore.getState().resetStudioWorkflow();
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: {
        "default-project": {
          bindings: {
            "character:char-1": {
              speakerId: "character:char-1",
              profileId: "missing-profile",
              defaultEngine: "qwen",
              defaultModelSize: "1.7B",
            },
          },
          voiceLines: {},
        },
      },
      voiceProfiles: {},
    });
    useStudioStore.setState({
      workflowConfig: { visualManualId: "manual-1" },
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            {
              characterId: "char-1",
              name: "独孤剑尘",
              aliases: [],
              note: "性别：男。年龄：青年。冷静克制。",
            },
          ],
          scenes: [],
          props: [],
        },
      ],
    });

    render(
      <ScriptAssetGenerationTab
        productionEpisodeId="chapter-001"
        scriptPlanCount={0}
        hasSeriesBible={false}
      />,
    );

    const brokenBadge = screen.getByText("音色异常");
    expect(brokenBadge).toBeTruthy();
    expect(brokenBadge.className).toContain("border-warning");
    expect(screen.queryByText("未分配音色")).toBeNull();
  });

  it("uses the shared role voice preview chain from script asset rows", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/ScriptAssetGenerationRow.tsx",
      ),
      "utf8",
    );

    expect(source).toContain('from "../assets/RoleVoicePreviewButton"');
    expect(source).toContain('from "./script-asset-voice-binding"');
    expect(source).toContain("getRoleVoiceSpeakerIds(row)");
    expect(source).toContain("resolveRoleVoiceBinding");
    expect(source).toContain("<RoleVoicePreviewButton");
    expect(source).not.toContain("`character:${characterId}`");
  });

  it("keeps the storyboard video generation stage focused on the node canvas", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const storyboardStart = source.indexOf('value="storyboard"');
    const storyboardEnd = source.indexOf('<TabsContent value="workbench"');
    const storyboardTabSource = source.slice(storyboardStart, storyboardEnd);

    expect(storyboardStart).toBeGreaterThan(-1);
    expect(storyboardEnd).toBeGreaterThan(storyboardStart);
    expect(storyboardTabSource).toContain("<ComfyCanvasSwap");
    expect(storyboardTabSource).not.toContain("<StoryboardTab");
    expect(storyboardTabSource).not.toContain("运行 AI 分镜计划");
    expect(storyboardTabSource).not.toContain("生成配音");
    expect(storyboardTabSource).not.toContain("添加分镜");
  });

  it("routes production planning actions through the split hook", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const hookSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useProductionPlanningActions.ts",
      ),
      "utf8",
    );

    expect(viewModelSource).toContain("useProductionPlanningActions");
    expect(indexSource).not.toContain("buildDirectorPlanMessages");
    expect(indexSource).not.toContain("buildStoryboardTableMessages");
    expect(indexSource).not.toContain('from "@/lib/studio/series-bible"');
    expect(indexSource).not.toContain("buildSeriesBible({");
    expect(hookSource).toContain("handleDirectorPlan");
    expect(hookSource).toContain("handleStoryboardTable");
    expect(hookSource).toContain("handleProductionNodeAction");
    expect(hookSource).toContain("handleBuildSeriesBible");
    expect(hookSource).toContain("auditDirectorPlanStructure");
    expect(hookSource).toContain("buildDirectorPlanRepairUserMessage");
    expect(hookSource).toContain("formatDirectorPlanAuditError");
    expect(hookSource).toContain("repairAttempted");
    expect(hookSource).toContain("createProductionAgentToolRegistry");
    expect(hookSource).toContain("writeDirectorPlan");
    expect(hookSource.indexOf("auditDirectorPlanStructure")).toBeLessThan(
      hookSource.indexOf("writeDirectorPlan"),
    );
    expect(hookSource).not.toContain('action.id === "sync-derived-assets"');
    expect(hookSource).not.toContain('action.id === "generate-derived-assets"');
    expect(hookSource).not.toContain('action.id === "generate-storyboard-images"');
    expect(hookSource).toContain('action.id === "rebuild-workbench-tracks"');
    expect(hookSource).toContain("【本次节点补充要求】");
  });

  it("routes script stage actions through the split hook", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const hookSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useScriptStageActions.ts",
      ),
      "utf8",
    );

    expect(viewModelSource).toContain("useScriptStageActions");
    expect(indexSource).not.toContain("buildStageMessages");
    expect(indexSource).not.toContain("buildStageReviewMessages");
    expect(indexSource).not.toContain("parseStageOutput");
    expect(indexSource).not.toContain("textStream");
    expect(hookSource).toContain("handleScriptStage");
    expect(hookSource).toContain("handleStageReview");
    expect(hookSource).toContain("scriptStreaming");
    expect(hookSource).toContain("buildScriptManualContext");
    // R2 缺席锁:旧全量上下文函数不得在剧本 hook 中被调用(hook 源内仅有裸词注释提及
    // 「buildStudioManualContext 另两调用方」,故锁调用形而非裸名,免注释误伤)
    expect(hookSource).not.toContain("buildStudioManualContext(");
    expect(hookSource).toContain("useReviewFeedback?: boolean");
    expect(hookSource).toContain("options?.useReviewFeedback");
    // F3:修订注入/旗标须过审核时效(isReviewFresh 共享函数,与 ScriptTab reviseMode 同口径,不两处各写)
    expect(hookSource).toContain("isReviewFresh");
  });

  it("does not wire the legacy production renderer into the workflow", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const runnerSource = readFileSync(
      join(
        process.cwd(),
        "frontend/lib/studio/production-runners.ts",
      ),
      "utf8",
    );

    expect(viewModelSource).not.toContain("useProductionRenderActions");
    expect(indexSource).not.toContain("createTrackRenderPlan");
    expect(indexSource).not.toContain("createEpisodeMergePlan");
    expect(indexSource).not.toContain("setRenderingTrackId");
    expect(runnerSource).not.toContain("renderTrackCandidate");
    expect(runnerSource).not.toContain("mergeEpisode");
  });

  it("routes novel analysis and asset extraction through the split hook", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const hookSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useNovelPipelineActions.ts",
      ),
      "utf8",
    );

    expect(viewModelSource).toContain("useNovelPipelineActions");
    expect(indexSource).not.toContain("buildNovelEventAnalysisMessages");
    expect(indexSource).not.toContain("parseNovelEventAnalysisLine");
    expect(indexSource).not.toContain("buildEntityExtractionMessages");
    expect(indexSource).not.toContain("parseEntityExtraction(");
    expect(indexSource).not.toContain("syncExtractedEntities(");
    expect(hookSource).toContain("handleNovelEventAnalysis");
    expect(hookSource).toContain("handleEntityExtraction");
    expect(hookSource).toContain("buildNovelEventAnalysisMessages");
    // 10-19 C1 Step 7(D22)随动:提取消息构造/解析随共用管线下沉
    // lib/studio/entity-extraction-runner.ts(单章与全书 runner 同一函数);
    // hook 旧锚 buildEntityExtractionMessages 改锚管线调用 extractChapterEntities,
    // 管线模块加正锚——所有权仍可追,index.tsx 负断言原样保留。
    expect(hookSource).toContain("extractChapterEntities");
    expect(hookSource).not.toContain("buildEntityExtractionMessages");
    const runnerSource = readFileSync(
      join(
        process.cwd(),
        "frontend/lib/studio/entity-extraction-runner.ts",
      ),
      "utf8",
    );
    expect(runnerSource).toContain("buildEntityExtractionMessages");
    expect(hookSource).toContain("createMystudioSinks");
  });

  it("computes workflow readiness through the split hook", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const hookSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/workflow-stage/useWorkflowReadiness.ts",
      ),
      "utf8",
    );

    expect(viewModelSource).toContain("useWorkflowReadiness");
    expect(indexSource).not.toContain("buildWorkflowReadiness");
    expect(indexSource).not.toContain("useTtsStore");
    expect(hookSource).toContain("buildWorkflowReadiness");
    expect(hookSource).toContain("useTtsStore");
    expect(hookSource).toContain("studioRenderer");
  });

  it("renders the native Remotion chapter workbench entry point", () => {
    render(
      <WorkbenchTab
        storyboards={[]}
        tracks={[
          {
            id: "track-1",
            episodeId: "episode-1",
            trackKey: "opening",
            storyboardIds: [],
            prompt: "opening prompt",
            duration: 4,
            candidateVideoIds: [],
            state: "idle",
          },
        ]}
        candidates={[]}
      />,
    );

    expect(screen.getByText("原生 Remotion Studio 章节工作台")).toBeTruthy();
    const preview = screen.getByRole("region", { name: "video-use 章节执行" });
    expect(preview.hasAttribute("data-video-use-preview")).toBe(true);
    expect(preview.getAttribute("data-video-use-status")).toBe("idle");
    expect(preview.getAttribute("data-video-use-mode")).toBe("editable-edl");
    expect(preview.getAttribute("data-video-use-derived-input-policy")).toBe("reject");
    expect(preview.getAttribute("data-video-use-storyboard-source-policy")).toBe("current-ready");
    // 12-18 WP4:分镜来源已是 ui/Select(Radix)——触发器不是 HTMLSelectElement,当前值回显在文案与探针锚上
    const sourceTrigger = screen.getByRole("combobox", { name: "分镜来源" });
    expect(sourceTrigger.hasAttribute("data-video-use-storyboard-source-policy-select")).toBe(true);
    expect(sourceTrigger.textContent).toContain("仅使用当前未过期分镜（默认）");
    expect(screen.getByRole("button", { name: "运行 video-use 预览" }).hasAttribute("data-video-use-run")).toBe(true);
    expect(preview.querySelector("[data-video-use-input-sha]")?.getAttribute("data-video-use-input-sha")).toBe("");
    expect(preview.querySelector("[data-hyperframes-status]")?.getAttribute("data-hyperframes-status")).toBe("idle");
    expect(screen.queryByText("ffmpeg-local")).toBeNull();
    expect(screen.queryByRole("button", { name: "旧拼接导出" })).toBeNull();
  });

  it("12-18 WP4:video-use 三个下拉换成 ui/Select 后,按探针锚选中选项即回写 data-video-use-*", () => {
    // 与装机冒烟(video-workflow-smoke.mjs)同一套定位:触发器按 data-* 锚、选项按 data-value、生效与否读预览区属性
    Element.prototype.scrollIntoView ??= vi.fn();
    render(
      <WorkbenchTab
        storyboards={[]}
        tracks={[
          {
            id: "track-1",
            episodeId: "episode-1",
            trackKey: "opening",
            storyboardIds: [],
            prompt: "opening prompt",
            duration: 4,
            candidateVideoIds: [],
            state: "idle",
          },
        ]}
        candidates={[]}
      />,
    );
    const preview = screen.getByRole("region", { name: "video-use 章节执行" });
    const cases = [
      ["[data-video-use-storyboard-source-policy-select]", "current-ready", "reuse-existing", "data-video-use-storyboard-source-policy", "复用已有分镜（跳过付费重生成，仍需确认）"],
      ["[data-video-use-mode-select]", "editable-edl", "flat-shot-mp4", "data-video-use-mode", "flat-shot-mp4（高级）"],
      ["[data-video-use-derived-input-policy-select]", "reject", "pad-video-to-audio", "data-video-use-derived-input-policy", "允许生成可追溯派生视频"],
    ] as const;
    for (const [anchor, before, after, attribute, optionLabel] of cases) {
      const trigger = preview.querySelector<HTMLButtonElement>(anchor);
      expect(trigger, anchor).toBeInstanceOf(HTMLButtonElement);
      expect(trigger!.getAttribute("role")).toBe("combobox");
      expect(trigger!.getAttribute("aria-label")).toBeTruthy();
      expect(preview.getAttribute(attribute)).toBe(before);
      fireEvent.keyDown(trigger!, { key: "ArrowDown" });
      const option = screen.getByRole("option", { name: optionLabel });
      expect(option.getAttribute("data-value")).toBe(after);
      fireEvent.click(option);
      expect(preview.getAttribute(attribute)).toBe(after);
      expect(trigger!.textContent).toContain(optionLabel);
    }
  });

  it("keeps the native Studio entry point when the chapter editing project is not prepared", () => {
    render(
      <WorkbenchTab
        storyboards={[]}
        tracks={[]}
        candidates={[]}
      />,
    );

    const handoff = screen.getByRole("region", { name: "Remotion 章节工作台准备" });
    expect(handoff.hasAttribute("data-remotion-handoff")).toBe(true);
    expect(handoff.getAttribute("data-remotion-host-readiness")).toBe("blocked");
    expect(handoff.getAttribute("data-remotion-current-slot-ready")).toBe("false");
    expect(screen.queryByRole("button", { name: "打开渲染设置" })).toBeNull();
  });

  it("shows hybrid shot audio status and SFX controls without introducing a timeline", () => {
    render(
      <WorkbenchTab
        projectId="project-a"
        storyboards={[{
          id: "shot-1",
          episodeId: "episode-1",
          index: 1,
          trackKey: "opening",
          trackId: "track-1",
          duration: 2,
          prompt: "shot prompt",
          videoDesc: "雨夜码头",
          assetIds: [],
          state: "ready",
          shotAudioBindings: [],
          cinematic: {
            preset: "cinematic-orbit",
            parallaxStrength: 0.35,
            dofAperture: 2.8,
          },
        } as unknown as StoryboardItem]}
        tracks={[]}
        candidates={[]}
      />,
    );

    expect(screen.getByRole("region", { name: "分镜音频操作" })).toBeTruthy();
    expect(screen.getByText("旁白配音 缺失 · 音效 未添加 · 第 1 版")).toBeTruthy();
    expect(document.querySelector("[data-cinematic-badge]")?.textContent).toContain("orbit");
    expect(screen.getByRole("button", { name: "导入音效" }).hasAttribute("disabled")).toBe(true);
    const slot = document.querySelector("[data-storyboard-shot-current-slot]");
    expect(slot?.getAttribute("data-storyboard-shot-id")).toBe("shot-1");
    expect(slot?.getAttribute("data-storyboard-shot-slot-status")).toBe("missing");
    expect(screen.queryByText("时间线")).toBeNull();
  });

  it("does not expose the legacy track candidate controls", () => {
    render(
      <WorkbenchTab
        storyboards={[
          {
            id: "shot-1",
            episodeId: "episode-1",
            index: 1,
            trackKey: "opening",
            trackId: "track-1",
            duration: 4,
            prompt: "shot prompt",
            videoDesc: "雨夜推进",
            assetIds: [],
            state: "ready",
            mediaRef: {
              kind: "image",
              path: "project-file://daojie/workflow-images/shot.png",
            },
            audioRef: { kind: "audio", path: "/tmp/shot.wav" },
          },
        ]}
        tracks={[
          {
            id: "track-1",
            episodeId: "episode-1",
            trackKey: "opening",
            storyboardIds: ["shot-1"],
            prompt: "opening prompt",
            duration: 4,
            candidateVideoIds: ["video-1"],
            selectedVideoId: "video-1",
            state: "ready",
          },
        ]}
        candidates={[
          {
            id: "video-1",
            trackId: "track-1",
            provider: "ffmpeg-local",
            filePath: "/tmp/video.mp4",
            state: "ready",
            createdAt: 1,
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "运行 video-use 预览" })).toBeTruthy();
    expect(screen.queryByText("ffmpeg-local")).toBeNull();
    expect(screen.queryByText("track-candidate")).toBeNull();
    expect(screen.queryByRole("button", { name: /^生成视频$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "重生成视频(H3)" }).hasAttribute("data-shot-h3-regen")).toBe(true);
    expect(screen.queryByRole("button", { name: /选择/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /删除/ })).toBeNull();
  });

  it("edits chapter ducking controls through a nested manifest CAS write", async () => {
    const binding = {
      schemaVersion: 2,
      bindingId: "bgm-1",
      bindingFingerprint: "f".repeat(64),
      projectId: "project-a",
      chapterId: "episode-1",
      source: {
        kind: "project-file",
        projectId: "project-a",
        relativePath: "remotion/audio/episode-1/shared/bgm/bgm.wav",
        contentSha256: "a".repeat(64),
      },
      sourceFingerprint: "a".repeat(64),
      sourceDurationUs: 5_000_000,
      sourceStartUs: 0,
      chapterStartUs: 0,
      durationUs: 5_000_000,
      volume: 0.25,
      fadeInUs: 120_000,
      fadeOutUs: 400_000,
      envelope: [{ timeUs: 0, gain: 1 }, { timeUs: 5_000_000, gain: 1 }],
      renderScope: "chapter",
      role: "bgm",
      ducking: { enabled: true, reductionDb: -12, attackUs: 120_000, releaseUs: 400_000 },
    };
    const manifest = {
      schemaVersion: 2,
      manifestFingerprint: "m".repeat(64),
      projectId: "project-a",
      chapterId: "episode-1",
      revision: 7,
      sourceSnapshotHash: "s".repeat(64),
      requiredShotIds: [],
      sharedAudioBindings: [binding],
      shots: [],
      renderSettings: {},
      createdAt: 1,
      updatedAt: 1,
    } as unknown as import("@/types/remotion-workspace").RemotionChapterManifestV2;
    const read = vi.fn(async () => ({ status: "ready" as const, manifest }));
    const write = vi.fn(async (_request: unknown) => ({ status: "written" as const, revision: 8 }));
    Object.defineProperty(window, "remotionChapterManifest", {
      configurable: true,
      value: { read, write },
    });
    Object.defineProperty(window, "remotionStudio", {
      configurable: true,
      value: { closeSession: vi.fn(async () => ({ status: "closed", projectId: "project-a" })) },
    });

    render(<WorkbenchTab projectId="project-a" episodeId="episode-1" storyboards={[]} tracks={[]} candidates={[]} />);
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "对白 ducking reduction(dB)" })).toBeTruthy());

    fireEvent.change(screen.getByRole("spinbutton", { name: "对白 ducking reduction(dB)" }), { target: { value: "-18" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "对白 ducking reduction(dB)" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole("spinbutton", { name: "对白 ducking attack(ms)" }), { target: { value: "250" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "对白 ducking attack(ms)" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByRole("spinbutton", { name: "对白 ducking release(ms)" }), { target: { value: "600" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "对白 ducking release(ms)" }));

    await waitFor(() => expect(write).toHaveBeenCalledTimes(3));
    const firstRequest = write.mock.calls[0]?.[0] as unknown as { expectedRevision: number; manifest: typeof manifest };
    const request = write.mock.calls.at(-1)?.[0] as unknown as { expectedRevision: number; manifest: typeof manifest };
    expect(firstRequest.expectedRevision).toBe(7);
    expect(firstRequest.manifest.revision).toBe(8);
    expect(request.expectedRevision).toBe(9);
    expect(request.manifest.revision).toBe(10);
    expect(request.manifest.sharedAudioBindings[0].ducking).toMatchObject({
      enabled: true,
      reductionDb: -18,
      attackUs: 250_000,
      releaseUs: 600_000,
    });
    expect(request.manifest.sharedAudioBindings[0].bindingFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(request.manifest.manifestFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("does not expose the legacy final merge control", () => {
    render(
      <WorkbenchTab
        storyboards={[]}
        tracks={[
          {
            id: "track-1",
            episodeId: "episode-1",
            trackKey: "opening",
            storyboardIds: [],
            prompt: "opening prompt",
            duration: 4,
            candidateVideoIds: [],
            state: "idle",
          },
        ]}
        candidates={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: "旧拼接导出" })).toBeNull();
    expect(screen.queryByRole("button", { name: "一键成片" })).toBeNull();
    expect(screen.getByRole("button", { name: "运行 video-use 预览" })).toBeTruthy();
  });
});

describe("workflow view entries in stage switcher", () => {
  it("declares imageWorkflow (and never storyboardPanel) entries in the orb panel", async () => {
    const { readFileSync } = await import("node:fs");
    // 09-10 终裁(两球一致):阶段清单抽成共享分区,契约锚随之迁移
    const source = readFileSync(
      "frontend/components/orbs/OrbStagesSection.tsx",
      "utf8",
    );
    expect(source).toContain("const WORKFLOW_VIEW_ITEMS = [");
    expect(source).not.toContain('id: "storyboardPanel"');
    expect(source).toContain('{ id: "imageWorkflow", label: "图像节点图" }');
    expect(source).toContain('data-orb-stage-item={view.id}');
    // 09-10 折叠化:分组语义由 OrbSection 原语承载(条件渲染,默认收起)
    expect(source).toContain('<OrbSection');
    expect(source).toContain('section="stages"');
    expect(source).toContain('title="切换阶段"');
    // 09-10 终裁(球是 1 个):唯一 AppOrb 消费共享分区(前往+切换阶段)
    const panelSource = readFileSync(
      "frontend/components/orbs/AppOrb.tsx",
      "utf8",
    );
    expect(panelSource).toContain("OrbStagesSection");
    expect(panelSource).toContain("OrbGotoSection");
  });
});

// 10-19-asset-stage-chapter-select:资产页章选择接线——页头共享选择器在座且唯一、点选派发
// switchChapter、装载窗口禁用生成区隐式章身份动作、生成区章身份显式改锚「选择器选中章」
// (assetChapterId,消除与『最新草稿优先』productionEpisodeId 的静默错章分叉)。
// 选择器行为测试(过滤/cap/键盘/装载)不在此复制,仍由 script-tab.test 经同一组件实例覆盖。
describe("资产页章选择接线", () => {
  const ch1 = {
    id: "chapter-001",
    index: 1,
    title: "第一章",
    sourceText: "原文",
    importedAt: 1,
  };
  const ch2 = {
    id: "chapter-002",
    index: 2,
    title: "第二章",
    sourceText: "原文二",
    importedAt: 2,
  };
  const extractBatch1 = {
    id: "extract-1",
    episodeId: "chapter-001",
    characters: [
      { characterId: "char-1", name: "独孤剑尘", aliases: [], note: "冷静克制" },
    ],
    scenes: [],
    props: [],
  };

  const setupStores = () => {
    useStudioStore.getState().resetStudioWorkflow();
    useStudioStore.setState({
      activeChapterId: null,
      chapterSwitchLoading: false,
      entityExtractions: [extractBatch1],
    });
    useCharacterLibraryStore.getState().reset();
    useProjectStore.setState({
      activeProjectId: "default-project",
      activeProject: {
        id: "default-project",
        name: "漫影工作室项目",
        createdAt: 1,
        updatedAt: 1,
      },
    });
    useTtsStore.setState({
      activeProjectId: "default-project",
      projects: { "default-project": { bindings: {}, voiceLines: {} } },
      voiceProfiles: {},
    });
  };

  const makeManagementProps = () => ({
    novelChapters: [ch1, ch2],
    agentWorkData: [],
    entityExtractions: [extractBatch1],
    extractAssets: vi.fn(),
    updateExtraction: vi.fn(),
    productionEpisodeId: "chapter-001",
    scriptPlanCount: 0,
    hasSeriesBible: false,
  });

  afterEach(() => {
    // 本 describe 的 switchChapter spy 须还原(spyOn 改写 store 实例方法,clearAllMocks 不复原)
    vi.restoreAllMocks();
    useStudioStore.setState({ activeChapterId: null, chapterSwitchLoading: false });
  });

  it("资产提取卡内挂共享章节选择器(标题说明布局之后):trigger 在座且页内唯一,缺省显示第一章", () => {
    setupStores();
    render(<ScriptAssetManagementTab {...makeManagementProps()} />);

    expect(screen.getByTestId("chapter-select-trigger")).toBeTruthy();
    expect(screen.getAllByTestId("chapter-select-trigger").length).toBe(1);
    expect(screen.getByTestId("chapter-select-trigger").textContent).toContain(
      "1. 第一章",
    );
  });

  it("10-20 D34 横排布局锚:章节选择器与全书提取入口都在「资产提取」标题同一头行内(非正文竖排)", () => {
    setupStores();
    render(<ScriptAssetManagementTab {...makeManagementProps()} />);

    // SectionShell 头行=section 首子元素(标题存在时);标题、章节选择器、
    // 全书提取入口三者同栖头行;正文(AssetsTab 章卡)不在头行
    const title = screen.getByText("资产提取", { selector: "h3" });
    const section = title.closest("section");
    expect(section).toBeTruthy();
    const headerRow = section?.firstElementChild ?? null;
    expect(headerRow).toBeTruthy();
    expect(headerRow?.contains(title)).toBe(true);
    expect(headerRow?.contains(screen.getByTestId("chapter-select-trigger"))).toBe(true);
    expect(headerRow?.contains(screen.getByTestId("book-extraction-entry"))).toBe(true);
    // 全书提取详情弹窗默认关闭:入口在座但面板控件不进文档
    expect(screen.queryByRole("button", { name: "开始提取" })).toBeNull();
  });

  it("10-20 单章铁律:资产提取卡只渲染选择器选中章单卡,切章后不与他章共存(数据不污染)", () => {
    setupStores();
    render(<ScriptAssetManagementTab {...makeManagementProps()} />);

    // 缺省激活第一章 → 只有第一章卡在文档,第二章标题不出现(选择器也只显第一章)
    expect(screen.getAllByText(/1\. 第一章/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/2\. 第二章/)).toBeNull();

    // 切到第二章 → 只有第二章卡(选择器+单卡同显第二章),第一章标题彻底消失
    act(() => {
      useStudioStore.setState({ activeChapterId: "chapter-002" });
    });
    expect(screen.getAllByText(/2\. 第二章/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1\. 第一章/)).toBeNull();
  });

  it("点选章项派发 useStudioStore.switchChapter(装载器接管,UI 只做触发器)", async () => {
    setupStores();
    const switchSpy = vi
      .spyOn(useStudioStore.getState(), "switchChapter")
      .mockImplementation(async () => {});
    render(<ScriptAssetManagementTab {...makeManagementProps()} />);

    fireEvent.click(screen.getByTestId("chapter-select-trigger"));
    await waitFor(() =>
      expect(screen.getByTestId("chapter-select-input")).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("option", { name: "2. 第二章" }));
    expect(switchSpy).toHaveBeenCalledWith("chapter-002");
  });

  it("切章装载窗口(chapterSwitchLoading)一键生成/重新识别/落地衍生资产禁用+装载 live region 在座", () => {
    setupStores();
    render(
      <ScriptAssetManagementTab
        {...makeManagementProps()}
        scriptPlanCount={1}
      />,
    );
    const generateBtn = screen.getByRole("button", {
      name: /本章资产一键生成/,
    }) as HTMLButtonElement;
    const rematchBtn = screen.getByRole("button", {
      name: "重新识别",
    }) as HTMLButtonElement;
    const derivedBtn = screen.getByRole("button", {
      name: "落地衍生资产",
    }) as HTMLButtonElement;
    // 装载前置基线:三钮可用(证明后述禁用可归因于装载窗口,而非既有禁用条件)
    expect(generateBtn.disabled).toBe(false);
    expect(rematchBtn.disabled).toBe(false);
    expect(derivedBtn.disabled).toBe(false);

    act(() => {
      useStudioStore.setState({ chapterSwitchLoading: true });
    });
    expect(generateBtn.disabled).toBe(true);
    expect(rematchBtn.disabled).toBe(true);
    expect(derivedBtn.disabled).toBe(true);
    // 共享选择器自带:触发钮禁用+装载 live region(行为细节由 script-tab.test 同组件实例覆盖)
    expect(
      (screen.getByTestId("chapter-select-trigger") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByTestId("chapter-switch-loading")).toBeTruthy();
  });

  it("章身份改锚:激活章切到无提取批的章后一键生成禁用(作用章=选择器选中章,非『最新草稿』回落)", () => {
    setupStores();
    render(<ScriptAssetManagementTab {...makeManagementProps()} />);
    const generateBtn = screen.getByRole("button", {
      name: /本章资产一键生成/,
    }) as HTMLButtonElement;
    // 基线:激活章缺省回退第一章(=productionEpisodeId prop 同章)→ 一键生成可用
    expect(generateBtn.disabled).toBe(false);

    // 切到第二章(无提取批):assetChapterId=chapter-002 → chapterBatch 无 → chapterRows
    // 空 → 一键生成自动禁用。若仍走全局 productionEpisodeId(chapter-001)则恒可用——
    // 禁用即证生成区作用章已改锚选择器选中章。
    act(() => {
      useStudioStore.setState({ activeChapterId: "chapter-002" });
    });
    expect(generateBtn.disabled).toBe(true);
    expect(screen.getByTestId("chapter-select-trigger").textContent).toContain(
      "2. 第二章",
    );
  });

  it("源码守卫:管理页改锚 assetChapterId+激活章订阅+共享选择器单源(ScriptTab 外迁不就地复制)", () => {
    const managementSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/ScriptAssetManagementTab.tsx",
      ),
      "utf8",
    );
    expect(managementSource).toContain("<ChapterSwitchSelect");
    expect(managementSource).toContain("productionEpisodeId={assetChapterId}");
    expect(managementSource).toContain("state.activeChapterId");

    const scriptTabSource = readFileSync(
      join(process.cwd(), "frontend/components/panels/studio/ScriptTab.tsx"),
      "utf8",
    );
    expect(scriptTabSource).toContain('from "./ChapterSwitchSelect"');
    // 双口径禁回流:选择器 DOM 不许在 ScriptTab 就地复制(R12 纪律)
    expect(scriptTabSource).not.toContain("chapter-select-trigger");
  });
});

describe("道劫真实手册到三阶段请求", () => {
  it.each([
    { stage: "script", module: "script_narrative", path: "script_narrative.md" },
    { stage: "planning", module: "director_planning_narrative", path: "driector_skills/director_planning_narrative.md" },
    { stage: "storyboard", module: "director_storyboard_table_narrative", path: "driector_skills/director_storyboard_table_narrative.md" },
  ].flatMap((stage) => ["full", "unselected", "missing-module", "missing-bundle"].map((variant) => ({ ...stage, variant }))))(
    "$stage / $variant：真实stored-copy、圣经和阶段交接到达AI请求，不回退种子",
    async ({ stage, module, path, variant }) => {
      const root = "story_skills/Daojie_xianxia/";
      const paths = ["README.md", "script_narrative.md", "driector_skills/director_planning_narrative.md", "driector_skills/director_storyboard_table_narrative.md", "driector_skills/director_style_card_fusion.md"];
      const files = paths.map((name) => ({
        relativePath: `${root}${name}`,
        content: readFileSync(join(process.cwd(), "frontend/assets/studio-manuals", root, name), "utf8"),
      }));
      const fullManual = buildStudioManualsFromSkillFiles("director", files)[0];
      expect(fullManual.source).toBe("stored-copy");
      expect(fullManual.moduleCount).toBe(5);
      const body = fullManual.modules[module].trim();
      expect(body.length).toBeGreaterThan(0);
      if (stage !== "script") expect(body.length).toBeGreaterThan(4000);
      const catalog = {
        visual: [],
        director: variant === "missing-bundle" ? [] : buildStudioManualsFromSkillFiles(
          "director", files.filter((file) => variant !== "missing-module" || file.relativePath !== `${root}${path}`),
        ),
      };
      useStudioStore.getState().resetStudioWorkflow();
      useProjectStore.setState({ activeProjectId: "director-request-test" });
      const chapter = { id: "director-case", index: 1, title: "边界探针", sourceText: "晏燎止步，听雨。", importedAt: 1 };
      const plan = {
        id: "director-plan-case", episodeId: chapter.id,
        theme: "只承接本场听雨", visualStyle: "当场墨韵", narrativeRhythm: "停步后聆听",
        sceneIntents: [{ sceneId: "Sc1", emotion: "戒备→安定", shotIntent: "保留门内外空间关系", spatial: "门内人物与门外雨幕" }],
        soundDirection: "原场雨声", transitions: "同场景硬切", derivedAssetPlan: [],
      };
      const workflowConfig = {
        ...useStudioStore.getState().workflowConfig,
        directorManualId: variant === "unselected" ? "" : "Daojie_xianxia",
        visualManualId: "",
      };
      const agentWorkData = [{ id: "case-script", key: "scriptDraft" as const, episodeId: chapter.id, data: chapter.sourceText, createdAt: 1, updatedAt: 1 }];
      useStudioStore.setState({
        workflowConfig, novelChapters: [chapter], agentWorkData, scriptPlans: [plan],
        entityExtractions: [{ id: "case-extraction", episodeId: chapter.id, characters: [], scenes: [], props: [] }],
      });
      installTextCompletionRuntime();
      installDiagnosticsRuntime();
      const bible = "本探针圣经：不新增人物、事件或融合进度。";
      (window as any).projectFiles = { readText: vi.fn(async () => ({ success: true, text: bible })) };
      aiManagerMocks.textStream.mockReset();
      // 只捕获生产hook真正送出的请求，明确失败回复避免将桩当成生成/写回成功。
      aiManagerMocks.textStream.mockResolvedValue({ success: false, error: "request-captured-only" });
      const saveAgentWorkData = vi.fn();
      if (stage === "script") {
        const { result } = renderHook(() => useScriptStageActions({
          workflowConfig, manualCatalog: catalog, projectName: "请求边界探针",
          novelChapterCount: 1, novelChapters: [chapter], agentWorkData, saveAgentWorkData,
        }));
        await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
      } else {
        const { result } = renderHook(() => useProductionPlanningActions({
          activeProjectId: "director-request-test", productionEpisodeId: chapter.id, manualCatalog: catalog,
          handleStageChange: vi.fn(), saveAgentWorkData, saveScriptPlan: vi.fn(), saveSeriesBible: vi.fn(),
        }));
        await act(async () => {
          if (stage === "planning") await result.current.handleProductionNodeAction({ id: "generate-director-plan", targetStage: "storyboard" });
          else await result.current.handleStoryboardTable(chapter.id);
        });
      }
      expect(aiManagerMocks.textStream).toHaveBeenCalledTimes(1);
      const messages = aiManagerMocks.textStream.mock.calls[0][0].messages as { role: string; content: string }[];
      const request = messages.map((message) => message.content).join("\n");
      expect(request).toContain(bible);
      if (variant === "full") {
        expect(request).toContain(body);
        expect(request).toContain(body.slice(-180));
      } else {
        expect(request).not.toContain(body);
        expect(request).not.toContain(body.slice(-180));
      }
      expect(request).not.toContain(fullManual.modules.director_style_card_fusion.trim());
      if (stage === "script") expect(request).not.toContain(fullManual.modules.README.trim());
      if (stage === "storyboard") expect(request).toContain(formatScriptPlanContext(plan));
      expect(saveAgentWorkData).not.toHaveBeenCalled();
    },
  );
});
