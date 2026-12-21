// @vitest-environment jsdom
/**
 * 批2「本章资产一键生成」UI 集成测试(10-11 pipeline-human-node-automation):
 * 按钮入口(资产生成区头部)→ 点击整批跑 → 跑完报表卡(成/失/渠道/成本)→
 * 失败清单行单独重试 → 关闭报表。生成链 mock 在 orchestrator 层
 * (批1 契约:runScriptAssetMediaTask 包装 generateAsset,不越层)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import {
  createDefaultFeatureBindings,
  useAPIConfigStore,
  type FeatureBindings,
  type IProvider,
} from "@/stores/ai/api-config-store";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useScriptAssetCostStore } from "@/stores/studio/script-asset-cost-store";
import { ScriptAssetGenerationTab } from "./ScriptAssetGenerationTab";
import { chapterAssetLedgerKey, useScriptAssetBatchStore } from "./script-asset-batch";
import {
  computeChapterScriptFingerprint,
  currentScriptFingerprintSnapshot,
} from "./chapter-pipeline-stale";
import {
  retryDerivedChainRow,
  retryFailedDerivedChainEntries,
  runDerivedAssetChain,
  useDerivedChainStore,
} from "./derived-asset-chain";

const orchestratorMocks = vi.hoisted(() => ({
  generateAsset: vi.fn(),
}));

vi.mock("@/lib/studio/asset-generation-orchestrator", () => ({
  generateAsset: orchestratorMocks.generateAsset,
}));

// 批3 衍生链 UI 接线测试用:编排入口 mock(批次态 store 保留真身)
vi.mock("./derived-asset-chain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./derived-asset-chain")>();
  return {
    ...actual,
    runDerivedAssetChain: vi.fn(),
    retryDerivedChainRow: vi.fn(),
    retryFailedDerivedChainEntries: vi.fn(),
  };
});

vi.mock("sonner", () => ({
  toast: {
    loading: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("@/lib/diagnostics/logger", () => ({
  createOperationId: (prefix: string) => `${prefix}-test`,
  logEvent: vi.fn().mockResolvedValue(undefined),
}));

const CHAPTER_ID = "chapter-001";
const PROJECT_ID = "proj-1";
const LEDGER_KEY = chapterAssetLedgerKey(PROJECT_ID, CHAPTER_ID);
const GENERATED_URL = "project-file://proj-1/workflow-images/assets/prop/asset-1.png";
const ABSOLUTE_SOURCE = "/Users/tester/漫影工作室/projects/proj-1/workflow-images/assets/prop/asset-1.png";

const LOCAL_PROVIDER: IProvider = {
  id: "manying-local-image",
  name: "漫影本地生图",
  platform: "manying-local-image",
  baseUrl: "http://127.0.0.1:17595/v1",
  apiKey: "manying-local-image",
  model: ["qwen-image-2-1"],
};

const CHAR_ASSET = {
  id: "char-duanbi",
  name: "断臂散修",
  description: "断臂老修士",
  visualTraits: "",
  projectId: PROJECT_ID,
  views: [],
  variations: [],
  createdAt: 1,
  updatedAt: 1,
};

const PROP_ASSET = { id: "prop-suoling", name: "锁灵链", description: "缚灵古链", imageUrl: "", folderId: null, projectId: PROJECT_ID, createdAt: 1 };

function libraryAsset(name: string) {
  return {
    id: `asset-lib-${name}`,
    source: "manying-local",
    type: "tool",
    name,
    description: name,
    filePath: `tool/${name}-asset.png`,
    state: "success",
  };
}

function seed() {
  useStudioStore.getState().resetStudioWorkflow();
  useStudioStore.setState({
    entityExtractions: [
      {
        id: "extract-1",
        episodeId: CHAPTER_ID,
        sourceId: "src-1",
        revision: 1,
        characters: [{ characterId: CHAR_ASSET.id, name: CHAR_ASSET.name, aliases: [] }],
        scenes: [],
        props: [{ assetId: PROP_ASSET.id, name: PROP_ASSET.name }],
      },
    ],
    workflowConfig: {
      ...useStudioStore.getState().workflowConfig,
      visualManualId: "ink",
    },
  });
  useCharacterLibraryStore.setState({
    characters: [CHAR_ASSET],
    folders: [],
    currentFolderId: null,
    selectedCharacterId: null,
  });
  usePropsLibraryStore.setState({ items: [PROP_ASSET], folders: [], selectedFolderId: "all" });
  const binding = ["manying-local-image:qwen-image-2-1"];
  useAPIConfigStore.setState({
    providers: [LOCAL_PROVIDER],
    featureBindings: {
      ...createDefaultFeatureBindings(),
      character_generation: binding,
      scene_generation: binding,
      prop_generation: binding,
    },
  });
  useScriptAssetCostStore.setState({ prices: {}, chapterCapCny: 10 });
  useScriptAssetBatchStore.setState({ runsByChapter: {} });
  useDerivedChainStore.setState({ runsByChapter: {} });
  (window as unknown as Record<string, unknown>).projectFiles = {
    saveImage: vi.fn(),
    getAbsolutePath: vi.fn().mockResolvedValue(ABSOLUTE_SOURCE),
  };
  (window as unknown as Record<string, unknown>).studioAssets = {
    getByName: vi.fn(async ({ name }: { name: string }) => libraryAsset(name)),
    add: vi.fn(async ({ name }: { name: string }) => libraryAsset(name)),
    batchMatch: vi.fn(),
  };
}

function renderTab() {
  render(
    <ScriptAssetGenerationTab
      productionEpisodeId={CHAPTER_ID}
      scriptPlanCount={0}
      hasSeriesBible={false}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const store of [usePropsLibraryStore, useCharacterLibraryStore]) {
    (store as unknown as { persist?: { setOptions: (o: unknown) => void } }).persist?.setOptions({
      storage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
  }
  seed();
  orchestratorMocks.generateAsset.mockReset();
  orchestratorMocks.generateAsset.mockImplementation(async (_task, onProgress) => {
    onProgress?.({ phase: "generating" });
    return { phase: "done", imageLocalPath: GENERATED_URL } as never;
  });
});

afterEach(cleanup);

describe("本章资产一键生成 UI", () => {
  it("提取集过期门(1011 用户令补):真值表三行——盖戳(真算)漂移→徽标亮+发车提示;无戳不比对;盖戳=现势→不亮不误报", async () => {
    seed();
    // 行1 现势剧本(scriptDraft)与批次盖戳不同 → 过期;盖戳用真实公式产出
    // (scriptPlanSourceFingerprint 同公式,对提取时旧剧本真算——防「有戳即亮」退化假阳)
    const oldStamp = computeChapterScriptFingerprint(CHAPTER_ID, {
      agentWorkData: [
        {
          key: "scriptDraft",
          episodeId: CHAPTER_ID,
          data: "# 提取时的旧剧本正文",
          updatedAt: 1,
        },
      ],
      novelChapters: [],
      scriptPlans: [],
    });
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "w-script-1",
          key: "scriptDraft",
          episodeId: CHAPTER_ID,
          data: "# 新版剧本正文(重写后)",
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      entityExtractions: [
        {
          ...useStudioStore.getState().entityExtractions[0]!,
          scriptFingerprint: oldStamp,
        },
      ],
    });
    renderTab();
    expect(await screen.findByText("提取已过期·剧本已更新")).toBeTruthy();

    // 发车前提示(行动时守卫,1011 用户令补):stale 场景点击一键生成 → toast.warning
    // 防静默烧图(徽标只是被动展示;1012 评审补——此前标题声称覆盖但零断言)。
    // 断言用硬编码文案锁内容(常量仅供组件侧防两处漂移,测试侧引用常量=同义反复)
    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    expect(toast.warning).toHaveBeenCalledWith(
      "剧本在提取后已更新：本次将按旧提取集生成，建议先在本页点「重新提取资产」",
    );
    // 提示后继续不阻断(G34 契约):批次照常发车走完(2 行全成)
    await waitFor(() => {
      expect(screen.getByText(/成 2 · 失 0/)).toBeTruthy();
    });
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(2);

    // 行2 无戳(存量批次)= 静默不比对,无徽标
    cleanup();
    seed();
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "w-script-2",
          key: "scriptDraft",
          episodeId: CHAPTER_ID,
          data: "# 剧本",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    renderTab();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /本章资产一键生成/ })).toBeTruthy();
    });
    expect(screen.queryByText("提取已过期·剧本已更新")).toBeNull();
    // 负向:无戳存量批次发车不误报(无 toast.warning)
    vi.mocked(toast.warning).mockClear();
    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    expect(toast.warning).not.toHaveBeenCalled();

    // 行3(1012 评审补)盖戳=现势指纹(刚提取完)→ 无徽标、发车不弹——若组件比对退化成
    // 「有戳即亮」(Boolean(stamp)),行1 仍亮、行2 仍不亮,唯本行必红
    cleanup();
    seed();
    useStudioStore.setState({
      agentWorkData: [
        {
          id: "w-script-3",
          key: "scriptDraft",
          episodeId: CHAPTER_ID,
          data: "# 剧本(提取时与现势一致)",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    const currentStamp = computeChapterScriptFingerprint(
      CHAPTER_ID,
      currentScriptFingerprintSnapshot(),
    );
    useStudioStore.setState({
      entityExtractions: [
        {
          ...useStudioStore.getState().entityExtractions[0]!,
          scriptFingerprint: currentStamp,
        },
      ],
    });
    renderTab();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /本章资产一键生成/ })).toBeTruthy();
    });
    expect(screen.queryByText("提取已过期·剧本已更新")).toBeNull();
    vi.mocked(toast.warning).mockClear();
    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("头部按钮入口:点击整批跑,跑完报表卡(成/渠道/成本)+断言全过", async () => {
    renderTab();

    const button = screen.getByRole("button", { name: /本章资产一键生成/ });
    expect(button).toBeTruthy();
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/成 2 · 失 0/)).toBeTruthy();
    });
    // 渠道分布+成本徽章(本地零计费)
    expect(screen.getByText(/渠道 本地:qwen-image-2-1×2/)).toBeTruthy();
    expect(screen.getByText(/成本 ¥0.00／预估 ¥0.00（上限 ¥10.00）/)).toBeTruthy();
    // 断言哨兵全过:scriptAsset 任务台账 success 且带资产库 filePath
    const tasks = useStudioStore
      .getState()
      .mediaTasks.filter((task) => task.kind === "scriptAsset");
    expect(tasks).toHaveLength(2);
    expect(tasks.every((task) => task.status === "success" && task.outputRef)).toBe(true);
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(2);
  });

  it("失败清单:失败行可见原因+单独重试翻绿;护栏拦截行也入清单可重试", async () => {
    orchestratorMocks.generateAsset.mockImplementationOnce(async () => {
      throw new Error("Failed to fetch");
    });
    renderTab();

    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    await waitFor(() => {
      expect(screen.getByText(/成 1 · 失 1/)).toBeTruthy();
    });
    // 失败行入清单:行名(资产行同名并存)+原因+重试按钮
    expect(screen.getAllByText("断臂散修").length).toBeGreaterThan(1);
    expect(screen.getByText("Failed to fetch")).toBeTruthy();
    const retryButton = screen.getByRole("button", { name: /重试/ });
    expect(retryButton).toBeTruthy();

    fireEvent.click(retryButton);
    await waitFor(() => {
      expect(screen.getByText(/成 2 · 失 0/)).toBeTruthy();
    });
    // 首跑 2 次(1败1成)+ 单行重试 1 次
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(3);
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining("断臂散修"),
      expect.anything(),
    );
  });

  it("serializes failed asset retries, including two different rows clicked in the same turn", async () => {
    orchestratorMocks.generateAsset
      .mockRejectedValueOnce(new Error("first failed"))
      .mockRejectedValueOnce(new Error("second failed"));
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    await screen.findByText(/成 0 · 失 2/);
    let finish!: (value: { phase: string; imageLocalPath: string }) => void;
    orchestratorMocks.generateAsset.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const [first, second] = screen.getAllByRole<HTMLButtonElement>("button", { name: "重试" });
    act(() => {
      first.click();
      second.click();
      first.click();
    });
    const secondLocked = second.disabled;
    await waitFor(() => expect(orchestratorMocks.generateAsset.mock.calls.length).toBeGreaterThanOrEqual(3));
    await act(async () => { finish({ phase: "done", imageLocalPath: GENERATED_URL }); });
    expect(secondLocked).toBe(true);
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(3);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "重试" }).disabled).toBe(false);
  });

  it("失败行重试过期守卫(G34):stale 场景点击失败行重试→toast.warning 用共享常量提示(提示后继续不阻断)", async () => {
    // fixture 同失败清单用例:首跑 1 败 1 成,失败行入清单
    orchestratorMocks.generateAsset.mockImplementationOnce(async () => {
      throw new Error("Failed to fetch");
    });
    renderTab();

    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    await waitFor(() => {
      expect(screen.getByText(/成 1 · 失 1/)).toBeTruthy();
    });

    // 跑完后再把批次盖旧戳(盖戳按提取时旧剧本真算;现势无 scriptDraft→漂移=stale)
    vi.mocked(toast.warning).mockClear();
    const oldStamp = computeChapterScriptFingerprint(CHAPTER_ID, {
      agentWorkData: [
        { key: "scriptDraft", episodeId: CHAPTER_ID, data: "# 提取时的旧剧本正文", updatedAt: 1 },
      ],
      novelChapters: [],
      scriptPlans: [],
    });
    useStudioStore.setState({
      entityExtractions: [
        { ...useStudioStore.getState().entityExtractions[0]!, scriptFingerprint: oldStamp },
      ],
    });
    // 徽标亮=组件已感知 stale(extractionStale 翻真)再点重试
    expect(await screen.findByText("提取已过期·剧本已更新")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /重试/ }));
    // 守卫提示被调:硬编码文案锁内容(与一键生成同款,防常量漂移后断言假绿)
    expect(toast.warning).toHaveBeenCalledWith(
      "剧本在提取后已更新：本次将按旧提取集生成，建议先在本页点「重新提取资产」",
    );
    // 提示后继续不阻断:重试照发,失败行翻绿
    await waitFor(() => {
      expect(screen.getByText(/成 2 · 失 0/)).toBeTruthy();
    });
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(3);
  });

  it("护栏拦截行入清单并带原因;关闭按钮清掉报表卡", async () => {
    // 云端通道 ¥6/张,上限 ¥4:角色(本地¥0)放行,道具 ¥6>¥4 拦截
    const FANREN: IProvider = {
      id: "fanren",
      name: "凡人",
      platform: "openai-compatible",
      baseUrl: "https://api.fanren.example/v1",
      apiKey: "sk-fanren-test",
      model: ["gpt-image-2"],
    };
    useAPIConfigStore.setState({
      providers: [LOCAL_PROVIDER, FANREN],
      featureBindings: {
        ...createDefaultFeatureBindings(),
        character_generation: ["manying-local-image:qwen-image-2-1"],
        scene_generation: ["manying-local-image:qwen-image-2-1"],
        prop_generation: ["fanren:gpt-image-2"],
      } satisfies Partial<FeatureBindings>,
    });
    useScriptAssetCostStore.setState({ prices: { "fanren:gpt-image-2": 6 }, chapterCapCny: 4 });

    renderTab();
    fireEvent.click(screen.getByRole("button", { name: /本章资产一键生成/ }));
    await waitFor(() => {
      expect(screen.getByText(/成 1 · 失 0 · 护栏拦截 1/)).toBeTruthy();
    });
    expect(screen.getByText(/成本护栏/)).toBeTruthy();
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(1);

    // 关闭报表卡
    fireEvent.click(screen.getByRole("button", { name: "关闭本章生成报表" }));
    await waitFor(() => {
      expect(screen.queryByText(/护栏拦截 1/)).toBeNull();
    });
  });

  it("无提取批次时按钮禁用(不误导可点)", () => {
    useStudioStore.setState({ entityExtractions: [] });
    renderTab();
    expect(
      (screen.getByRole("button", { name: /本章资产一键生成/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("落地衍生资产·衍生链闭环 UI(批3)", () => {
  function renderTabWithPlan() {
    return render(
      <ScriptAssetGenerationTab
        productionEpisodeId={CHAPTER_ID}
        scriptPlanCount={1}
        hasSeriesBible={false}
      />,
    );
  }

  beforeEach(() => {
    useProjectStore.setState({ activeProjectId: PROJECT_ID });
    vi.mocked(retryDerivedChainRow).mockReset();
  });

  it.each(["batch", "derived"] as const)("shares the chapter cap and keeps both reports while %s retries", async (firstLane) => {
    const derived = await vi.importActual<typeof import("./derived-asset-chain")>("./derived-asset-chain");
    vi.mocked(runDerivedAssetChain).mockImplementationOnce(derived.runDerivedAssetChain);
    vi.mocked(retryDerivedChainRow).mockImplementation(derived.retryDerivedChainRow);
    useCharacterLibraryStore.setState({ characters: [{ ...CHAR_ASSET, thumbnailUrl: GENERATED_URL }] });
    useStudioStore.setState({ scriptPlans: [{
      id: "plan-1", episodeId: CHAPTER_ID, sourceId: "src-1", revision: 1,
      theme: "", visualStyle: "", narrativeRhythm: "", sceneIntents: [], soundDirection: "", transitions: "",
      derivedAssetPlan: [{ parentAssetId: CHAR_ASSET.name, state: "雨夜湿衣", reason: "雨夜镜头复用" }],
    }] });
    const provider: IProvider = {
      ...LOCAL_PROVIDER, id: "cloud", platform: "openai-compatible",
      baseUrl: "https://test.example/v1", model: ["test-image"],
    };
    const binding = ["cloud:test-image"];
    useAPIConfigStore.setState({
      providers: [provider],
      featureBindings: { ...createDefaultFeatureBindings(), character_generation: binding, prop_generation: binding },
    });
    const priorSpend = firstLane === "derived" ? 12 : 0;
    useScriptAssetCostStore.setState({ prices: { "cloud:test-image": 6 }, chapterCapCny: priorSpend });
    if (priorSpend) {
      orchestratorMocks.generateAsset
        .mockRejectedValueOnce(new Error("batch generation failed"))
        .mockRejectedValueOnce(new Error("derived generation failed"));
    }
    const tab = renderTabWithPlan();

    const exception = priorSpend ? "失 1" : "护栏拦截 1";
    fireEvent.click(screen.getByRole("button", { name: "本章资产一键生成" }));
    await screen.findByText(new RegExp(`本章资产生成：.*${exception}`));
    fireEvent.click(screen.getByRole("button", { name: "落地衍生资产" }));
    const derivedReport = (await screen.findByText(new RegExp(`衍生链：.*${exception}`))).closest<HTMLElement>("[data-derived-chain-strip]")!;
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(priorSpend ? 2 : 0);
    orchestratorMocks.generateAsset.mockClear();
    useScriptAssetCostStore.setState({ chapterCapCny: priorSpend + 10 });

    let finishImage!: (result: { phase: string; imageLocalPath: string }) => void;
    const pending = new Promise<{ phase: string; imageLocalPath: string }>((resolve) => { finishImage = resolve; });
    orchestratorMocks.generateAsset.mockReturnValueOnce(pending);
    const derivedRetry = within(derivedReport).getByRole<HTMLButtonElement>("button", { name: "重试" });
    const batchRetry = screen.getAllByRole<HTMLButtonElement>("button", { name: "重试" }).find((button) => button !== derivedRetry)!;
    const [first, second] = firstLane === "batch" ? [batchRetry, derivedRetry] : [derivedRetry, batchRetry];
    const batchClose = screen.getByRole<HTMLButtonElement>("button", { name: "关闭本章生成报表" });
    const derivedClose = screen.getByRole<HTMLButtonElement>("button", { name: "关闭衍生链报表" });
    act(() => {
      first.click();
      second.click();
      batchClose.click();
      derivedClose.click();
      useScriptAssetBatchStore.getState().clearRun(LEDGER_KEY);
      useDerivedChainStore.getState().clearRun(LEDGER_KEY);
    });
    const lockedDuringRetry = [second.disabled, batchClose.disabled, derivedClose.disabled];
    await waitFor(() => expect(orchestratorMocks.generateAsset).toHaveBeenCalled());
    const copyProjectId = "proj-copy";
    const copyKey = chapterAssetLedgerKey(copyProjectId, CHAPTER_ID);
    act(() => { useProjectStore.setState({ activeProjectId: copyProjectId }); });
    const otherProjectReports = ["关闭本章生成报表", "关闭衍生链报表"].map(
      (name) => screen.queryByRole("button", { name }),
    );
    const otherProjectCanRun = !screen.getByRole<HTMLButtonElement>(
      "button", { name: "本章资产一键生成" },
    ).disabled;
    const batchStore = useScriptAssetBatchStore.getState();
    const derivedStore = useDerivedChainStore.getState();
    act(() => {
      batchStore.finishRun(copyKey, { ...batchStore.runsByChapter[LEDGER_KEY]!.report!, spentCny: 1 });
      derivedStore.finishRun(copyKey, { ...derivedStore.runsByChapter[LEDGER_KEY]!.report!, spentCny: 2 });
    });
    fireEvent.click(screen.getByRole("button", { name: "关闭本章生成报表" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭衍生链报表" }));
    const reportsAfterCopyClose = ["关闭本章生成报表", "关闭衍生链报表"].map(
      (name) => screen.queryByRole("button", { name }),
    );
    tab.unmount();
    useProjectStore.setState({ activeProjectId: PROJECT_ID });
    renderTabWithPlan();
    const originalLocks = ["关闭本章生成报表", "关闭衍生链报表"].map(
      (name) => screen.queryByRole<HTMLButtonElement>("button", { name })?.disabled,
    );
    await act(async () => { finishImage({ phase: "done", imageLocalPath: GENERATED_URL }); });
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(1);
    expect(lockedDuringRetry).toEqual([true, true, true]);
    expect(otherProjectReports).toEqual([null, null]);
    expect(otherProjectCanRun).toBe(true);
    expect(reportsAfterCopyClose).toEqual([null, null]);
    expect(originalLocks).toEqual([true, true]);

    const remainingRetry = screen.getByRole<HTMLButtonElement>("button", { name: "重试" });
    expect(remainingRetry.disabled).toBe(false);
    vi.mocked(toast.error).mockClear();
    await act(async () => { fireEvent.click(remainingRetry); });
    expect(orchestratorMocks.generateAsset).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/成本护栏.*¥6\.00/), ...(
      firstLane === "derived" ? [expect.anything()] : []
    ));
    const spent = (useScriptAssetBatchStore.getState().runsByChapter[LEDGER_KEY]?.report?.spentCny ?? 0)
      + (useDerivedChainStore.getState().runsByChapter[LEDGER_KEY]?.report?.spentCny ?? 0);
    expect(spent).toBe(priorSpend + 6);
  });

  it("按钮直连衍生链全链(落地→父图→衍生图),带章/项目/视觉手册", async () => {
    vi.mocked(runDerivedAssetChain).mockResolvedValue(null);
    renderTabWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /落地衍生资产/ }));
    await waitFor(() => {
      expect(runDerivedAssetChain).toHaveBeenCalledWith({
        chapterId: CHAPTER_ID,
        projectId: PROJECT_ID,
        visualManualId: "ink",
      });
    });
  });

  it("无导演规划(scriptPlanCount=0)按钮禁用——链入口守卫前置到 UI", () => {
    renderTab();
    expect(
      (screen.getByRole("button", { name: /落地衍生资产/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("跑完报表条:成/失/落地/补父图+例外清单统一重试+单行重试+关闭", async () => {
    useDerivedChainStore.setState({
      runsByChapter: {
        [LEDGER_KEY]: {
          chapterId: CHAPTER_ID,
          status: "done",
          progress: { done: 2, total: 2, currentName: "" },
          report: {
            chapterId: CHAPTER_ID,
            startedAt: 1,
            finishedAt: 2,
            durationMs: 1,
            total: 2,
            successCount: 1,
            failedCount: 1,
            blockedCount: 0,
            skippedCount: 0,
            unmatchedCount: 0,
            rows: [
              {
                key: "derived:断臂散修:雨夜湿衣",
                parentName: "断臂散修",
                state: "雨夜湿衣",
                kind: "character",
                status: "success",
                statusLabel: "成功",
                costCny: 0,
                unpriced: false,
              },
              {
                key: "derived:锁灵链:崩碎",
                parentName: "锁灵链",
                state: "崩碎",
                kind: "prop",
                status: "failed",
                statusLabel: "失败",
                errorReason: "生图 503",
                costCny: 0,
                unpriced: false,
              },
            ],
            landedCount: 2,
            alreadyCompleteCount: 0,
            parentGeneratedCount: 1,
            spentCny: 0,
            capCny: 10,
            unpricedCount: 0,
            channelCounts: [],
          },
        },
      },
    });
    renderTabWithPlan();

    expect(screen.getByText(/衍生链：成 1 · 失 1/)).toBeTruthy();
    expect(screen.getByText(/落地 2 条 · 补父图 1 张/)).toBeTruthy();
    // 例外行可见+单行重试走 retryDerivedChainRow
    expect(screen.getByText(/生图 503/)).toBeTruthy();
    let finishRetry!: () => void;
    vi.mocked(retryDerivedChainRow).mockImplementationOnce(() => new Promise((resolve) => { finishRetry = resolve; }));
    const single = screen.getByRole<HTMLButtonElement>("button", { name: /^重试$/ });
    const retryAll = screen.getByRole<HTMLButtonElement>("button", { name: /统一重试\(1\)/ });
    act(() => {
      single.click();
      single.click();
      retryAll.click();
    });
    const allLocked = retryAll.disabled;
    await waitFor(() => {
      expect(retryDerivedChainRow).toHaveBeenCalledWith({
        chapterId: CHAPTER_ID,
        projectId: PROJECT_ID,
        visualManualId: "ink",
        parentName: "锁灵链",
        state: "崩碎",
      });
    });
    await act(async () => { finishRetry(); });
    expect(allLocked).toBe(true);
    expect(retryDerivedChainRow).toHaveBeenCalledOnce();
    expect(retryFailedDerivedChainEntries).not.toHaveBeenCalled();
    // 统一重试走 retryFailedDerivedChainEntries(批完统一重试语义)
    vi.mocked(retryFailedDerivedChainEntries).mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: /统一重试\(1\)/ }));
    await waitFor(() => {
      expect(retryFailedDerivedChainEntries).toHaveBeenCalledWith({
        chapterId: CHAPTER_ID,
        projectId: PROJECT_ID,
        visualManualId: "ink",
      });
    });
    let finishRun!: (value: null) => void;
    vi.mocked(runDerivedAssetChain).mockImplementationOnce(() => new Promise((resolve) => { finishRun = resolve; }));
    const run = screen.getByRole<HTMLButtonElement>("button", { name: /落地衍生资产/ });
    // 1221 加固:上一轮「统一重试」的收尾(finally 清 pendingRuns)在其后的微任务里,重渲染
    // 排在 setImmediate;慢 runner 上测试先于它继续时按钮还禁着,click 落空=runDerivedAssetChain 不被调
    await waitFor(() => { expect(run.disabled).toBe(false); });
    act(() => {
      run.click();
      single.click();
      retryAll.click();
    });
    const rowLockedByRun = single.disabled;
    await act(async () => { finishRun(null); });
    expect(rowLockedByRun).toBe(true);
    expect(retryDerivedChainRow).toHaveBeenCalledOnce();
    expect(retryFailedDerivedChainEntries).toHaveBeenCalledOnce();
    expect(single.disabled).toBe(false);
    // 关闭报表条
    fireEvent.click(screen.getByRole("button", { name: "关闭衍生链报表" }));
    await waitFor(() => {
      expect(screen.queryByText(/衍生链：成 1 · 失 1/)).toBeNull();
    });
  });
});
