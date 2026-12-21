// @vitest-environment jsdom
/**
 * 10-24 布局重造批1 · 复审 M2 补件:对话框级保全项(#12-17)render+click 交互测试
 * + 基础信息折叠开关与 localStorage 态记忆交互测试(原仅源码字符串断言,复审要求补齐)。
 * 桥/生成编排/润色走 vi.mock 控制桩,弹窗与表单全真实渲染。
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioAssetDetailView } from "./StudioAssetDetailView";
import { GlobalConfirmDialog } from "@/components/GlobalConfirmDialog";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { toRoleSpeakerId } from "@/lib/tts/role-speaker-id";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StudioAssetSummary } from "@/types/studio-assets";

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  delete: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  listFamily: vi.fn(),
  generateAsset: vi.fn(),
  polishAssetPrompt: vi.fn(),
  typeShot: vi.fn(),
  expressionSheet: vi.fn(),
  saveImageToLibrary: vi.fn(),
}));

vi.mock("@/lib/bridge/studio-assets", () => ({
  getStudioAssetsBridge: () => ({
    update: mocks.update,
    delete: mocks.delete,
    get: mocks.get,
    list: mocks.list,
    listFamily: mocks.listFamily,
  }),
}));

vi.mock("@/lib/studio/asset-generation-orchestrator", () => ({
  generateAsset: mocks.generateAsset,
}));

// 批3(10-24):按型出图 service 打桩(generateAssetTypeShot 桩;型档案/队列计划保真源),
// 表情差分 service 与持久化落库同步打桩——一键补缺队列交互测试可控驱动。
// 10-25 分层面板役:表情差分桩改 importOriginal 透传(弹窗直读九宫格指令常量
// EXPRESSION_I2I_INSTRUCTION 入指令卡,全量 factory 桩会缺该导出)。
vi.mock("@/lib/studio/asset-type-shot", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/studio/asset-type-shot")>();
  return { ...original, generateAssetTypeShot: mocks.typeShot };
});

vi.mock("@/lib/studio/asset-expression-sheet", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/studio/asset-expression-sheet")>();
  return { ...original, generateAssetExpressionSheet: mocks.expressionSheet };
});

vi.mock("./studio-asset-generation-persistence", () => ({
  persistGeneratedAssetPromptToLibrary: vi.fn().mockResolvedValue(true),
  saveGeneratedAssetImageToLibrary: mocks.saveImageToLibrary,
}));

// 批2(10-24):大图预览 MediaPreviewModal 打桩——本文件只断言「预览序列=当前节
// 图集」的装配契约(节内 url 序+节内局部序),缩放/翻页交互属 Modal 自件不重测。
vi.mock("@/components/ui/media-preview-modal", () => ({
  ImagePreviewModal: (props: { imageUrls: string[]; initialIndex: number }) => (
    <div
      data-testid="asset-preview-modal"
      data-urls={(props.imageUrls ?? []).join(",")}
      data-initial-index={String(props.initialIndex ?? 0)}
    />
  ),
}));

vi.mock("@/lib/ai/prompt-polisher", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai/prompt-polisher")>();
  return { ...original, polishAssetPrompt: mocks.polishAssetPrompt };
});

function roleAsset(overrides: Partial<StudioAssetSummary> = {}): StudioAssetSummary {
  return {
    id: "role-1",
    source: "manying-local",
    type: "role",
    name: "玄止",
    description: "北境剑修",
    ...overrides,
  };
}

function renderDialog(asset: StudioAssetSummary = roleAsset(), onOpenChange = vi.fn()) {
  const view = render(
    <><StudioAssetDetailView asset={asset} onBack={onOpenChange} /><GlobalConfirmDialog /></>,
  );
  return { ...view, onOpenChange };
}

/** 同宿主 rerender 切资产行(1120 独立页:宿主二态换 target=prop 变更)。 */
function rerenderWithAsset(
  view: ReturnType<typeof renderDialog>,
  asset: StudioAssetSummary,
) {
  view.rerender(<><StudioAssetDetailView asset={asset} onBack={view.onOpenChange} /><GlobalConfirmDialog /></>);
}

beforeEach(() => {
  window.localStorage.clear();
  mocks.update.mockReset().mockResolvedValue({ id: "role-1" });
  mocks.delete.mockReset().mockResolvedValue(true);
  mocks.get.mockReset().mockResolvedValue(null);
  mocks.list.mockReset().mockResolvedValue({ items: [] });
  mocks.listFamily.mockReset().mockResolvedValue([]);
  mocks.generateAsset.mockReset().mockResolvedValue({ phase: "failed", error: "stub-fail" });
  mocks.polishAssetPrompt.mockReset().mockResolvedValue({ status: "success", prompt: "润色后的提示词" });
  mocks.typeShot.mockReset().mockResolvedValue({ phase: "failed", error: "stub-fail" });
  mocks.expressionSheet.mockReset().mockResolvedValue({ phase: "failed", error: "stub-fail" });
  mocks.saveImageToLibrary.mockReset().mockResolvedValue(true);
  useStudioStore.setState({
    workflowConfig: { ...useStudioStore.getState().workflowConfig, visualManualId: undefined },
  });
  useTtsStore.setState({ activeProjectId: null, projects: {}, voiceProfiles: {} });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("StudioAssetDetailView 交互(10-24 批1 复审 M2:对话框级保全项 render+click)", () => {
  it("#14 保存:编辑名字后点保存,草稿四字段经桥 update 落库", async () => {
    const { onOpenChange } = renderDialog();

    const nameInput = screen.getByPlaceholderText("主名字;副名字1;副名字2");
    fireEvent.change(nameInput, { target: { value: "玄止;玄公子" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    // Phase C(10-25 追加令):保存随带按型主体句槽(已水合=空表照写清槽;
    // 补检1 修复:未水合窗口该键缺席防清库——两形皆合法,放宽为部分匹配)
    expect(mocks.update).toHaveBeenCalledWith({
      id: "role-1",
      updates: expect.objectContaining({ name: "玄止;玄公子", description: "北境剑修", prompt: "", setting: "" }),
    });
    // 保存不关弹窗(继续编辑语义)
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("#15 删除资产:等待应用内确认,忽略重复触发,仅删除一次", async () => {
    const { onOpenChange } = renderDialog();

    const trigger = screen.getByRole("button", { name: "删除" });
    act(() => {
      trigger.click();
      trigger.click();
    });
    const dialog = screen.getByRole("alertdialog", { name: "删除素材「玄止」" });
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(useConfirmDialogStore.getState().queue).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "删除素材" }));

    await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith("role-1"));
    expect(mocks.delete).toHaveBeenCalledOnce();
    // 1120 独立页:删除成功=返回列表(onBack;旧 onOpenChange(false) 语义随迁)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalled());
  });

  it("#15 删除资产:取消确认零副作用", async () => {
    const { onOpenChange } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "保留素材" })));

    expect(mocks.delete).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("资产 A→B→A 后，旧确认不得删除重新打开的 A", async () => {
    const asset = roleAsset();
    const view = renderDialog(asset);
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    rerenderWithAsset(view, roleAsset({ id: "role-2", name: "青霜" }));
    rerenderWithAsset(view, asset);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "删除素材" })));
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(view.onOpenChange).not.toHaveBeenCalled();
  });

  it("同一渲染批次内项目 A→B→A，旧确认也失效", async () => {
    const previous = useProjectStore.getState().activeProjectId;
    try {
      await act(async () => { useProjectStore.setState({ activeProjectId: "project-a" }); });
      renderDialog();
      fireEvent.click(screen.getByRole("button", { name: "删除" }));
      act(() => {
        useProjectStore.setState({ activeProjectId: "project-b" });
        useProjectStore.setState({ activeProjectId: "project-a" });
      });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "删除素材" })));
      expect(mocks.delete).not.toHaveBeenCalled();
    } finally {
      await act(async () => { useProjectStore.setState({ activeProjectId: previous }); });
    }
  });

  it("#12 一键生成(10-26 用户令:按钮砍除,不渲染;生成走各型节头钮)", () => {
    renderDialog();
    expect(screen.queryByRole("button", { name: /一键生成/ })).toBeNull();
  });

  it("#13 润色提示词(10-26 用户令:按钮砍除,不渲染)", () => {
    renderDialog();
    expect(screen.queryByRole("button", { name: /润色/ })).toBeNull();
  });

  it("#16 更换音色:未分配卡点击打开选音频弹窗(搜索框可见)", async () => {
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: /尚未分配音色/ }));

    expect(await screen.findByPlaceholderText("搜索音频名称或文件名")).toBeTruthy();
  });

  it("#16/#17 已绑定态:更换音色入口与试听按钮同卡可达,试听点击不炸", () => {
    const speakerId = toRoleSpeakerId("role-1");
    // 绑定须落在 RoleVoiceAssignDialog 挂载效应会切到的 tts 活动项目上
    // (其 setActiveProjectId=scopeTtsStateToProject 会整表重指到 project-store 的 activeProjectId)
    const ttsProjectId = useProjectStore.getState().activeProjectId ?? "default-project";
    useTtsStore.setState({
      activeProjectId: ttsProjectId,
      projects: {
        [ttsProjectId]: {
          voiceLines: {},
          bindings: {
            [speakerId]: { speakerId, profileId: "prof-1", defaultEngine: "qwen", defaultModelSize: "medium" },
          },
        },
      },
      voiceProfiles: {
        "prof-1": {
          id: "prof-1",
          name: "少年音",
          type: "preset",
          language: "zh",
          defaultEngine: "qwen",
          presetVoiceId: "voice-1",
          createdAt: 1,
          updatedAt: 1,
        },
      },
    });
    renderDialog();

    expect(screen.getByText("更换音色")).toBeTruthy();
    const previewButton = screen.getByRole("button", { name: "试听音色" }) as HTMLButtonElement;
    expect(previewButton.disabled).toBe(false);
    fireEvent.click(previewButton);
    expect(screen.getByRole("button", { name: "试听音色" })).toBeTruthy();
  });

  it("基础信息折叠开关:点选隐藏四行网格留摘要(保存/删除=页头常驻),localStorage 记忆跨渲染", async () => {
    renderDialog();

    // 缺省展开:四行网格字段可见(10-25 分层面板:「出图提示词」区改造为「提示词」
    // 区,标签随迁为「提示词」+「主体句」)
    expect(screen.getByPlaceholderText("主名字;副名字1;副名字2")).toBeTruthy();
    // 10-27 用户令:主体句标签已删(区头零控件),以提示词框在场为准
    expect(screen.getByPlaceholderText("暂无出图提示词")).toBeTruthy();
    expect(window.localStorage.getItem("asset-dialog-meta-collapsed")).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "基础信息" }));

    // 折叠:字段隐、摘要(资产名,与页头同名并存)+保存/删除仍可达(页头常驻单真源)
    expect(screen.queryByPlaceholderText("主名字;副名字1;副名字2")).toBeNull();
    expect(screen.queryByPlaceholderText("暂无出图提示词")).toBeNull();
    expect(screen.getAllByText("玄止").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "保存" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "删除" })).toBeTruthy();
    expect(window.localStorage.getItem("asset-dialog-meta-collapsed")).toBe("1");

    // 态记忆:重开(重新渲染)仍折叠,不需再点
    cleanup();
    renderDialog();
    expect(screen.queryByPlaceholderText("主名字;副名字1;副名字2")).toBeNull();
    expect(screen.getByRole("button", { name: "基础信息" }).getAttribute("aria-expanded")).toBe("false");

    // 再点展开还原,localStorage 回 "0"
    fireEvent.click(screen.getByRole("button", { name: "基础信息" }));
    expect(screen.getByPlaceholderText("主名字;副名字1;副名字2")).toBeTruthy();
    expect(window.localStorage.getItem("asset-dialog-meta-collapsed")).toBe("0");
  });

  it("1120 独立页:页头「返回列表」=唯一返回口(onBack;Esc 不再关详情页)", () => {
    // 页容器语义:无 Dialog role,Esc 天然不关页(只关页内子弹窗)
    expect(screen.queryByRole("dialog")).toBeNull();
    const { onOpenChange } = renderDialog();
    expect(screen.getByRole("region", { name: "资产详情 玄止" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "返回列表" }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);

    // Esc 不触发返回(页容器非模态,键盘事件零绑定)
    fireEvent.keyDown(screen.getByRole("region", { name: "资产详情 玄止" }), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it("1120 三令2:图片区整区折叠——摘要行(N 型 · M 张)+localStorage 记忆", () => {
    renderDialog(roleAsset({
      images: [{ name: "玄止_无衣物定妆_v1", filePath: "role/f1.png", url: "media://f1" }],
    }));

    // 缺省展开:九型分节视图在场,无摘要行
    expect(screen.getByRole("button", { name: "一键生图" })).toBeTruthy();
    expect(window.localStorage.getItem("asset-detail-gallery-collapsed")).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "图片" }));

    // 折叠:分节视图隐,摘要行在场(型数=型谱计数;张数=展示序)
    expect(screen.queryByRole("button", { name: "一键生图" })).toBeNull();
    expect(screen.getByText(/型 · \d+ 张/)).toBeTruthy();
    expect(window.localStorage.getItem("asset-detail-gallery-collapsed")).toBe("1");

    // 态记忆:重开(重新渲染)仍折叠
    cleanup();
    renderDialog(roleAsset({
      images: [{ name: "玄止_无衣物定妆_v1", filePath: "role/f1.png", url: "media://f1" }],
    }));
    expect(screen.queryByRole("button", { name: "一键生图" })).toBeNull();
    expect(screen.getByRole("button", { name: "图片" }).getAttribute("aria-expanded")).toBe("false");

    // 再点展开还原
    fireEvent.click(screen.getByRole("button", { name: "图片" }));
    expect(screen.getByRole("button", { name: "一键生图" })).toBeTruthy();
    expect(window.localStorage.getItem("asset-detail-gallery-collapsed")).toBe("0");
  });

  it("1120 R4 随迁:详情视图自取族图(键=资产名),连点换行晚到旧族图丢弃", async () => {
    // 桥 mock 补 listFamily(族聚显;fetchFamilyImageEntries 已迁 View 内部 effect)
    const slow = { resolve: undefined as unknown as ((v: unknown[]) => void) | undefined };
    mocks.listFamily
      .mockImplementationOnce(
        () => new Promise((resolve) => { slow.resolve = resolve as (v: unknown[]) => void; }),
      )
      .mockResolvedValueOnce([{
        id: "role-2", name: "独孤剑尘", type: "role", source: "manying-local",
        previewUrl: "asset-file://role/solo.png", filePath: "role/solo.png",
      }]);

    const view = renderDialog();
    await waitFor(() => expect(mocks.listFamily).toHaveBeenCalledWith({ type: "role", name: "玄止" }));

    // 切资产行:晚到的旧族图(玄止族)不得覆盖新行(独孤剑尘族)
    rerenderWithAsset(view, roleAsset({ id: "role-2", name: "独孤剑尘" }));
    await act(async () => { slow.resolve?.([]); });
    await waitFor(() =>
      expect(mocks.listFamily).toHaveBeenCalledWith({ type: "role", name: "独孤剑尘" }),
    );
  });
});

describe("StudioAssetDetailView · 批2(10-24):放大钮预览序列=当前节图集(节内上下张)", () => {
  /** 同节三图(人物多视图=_三视图_+_正视图_,10-25 裁定正视图并入)+无标记图(早期未分类)。 */
  function typedRoleAsset(): StudioAssetSummary {
    return roleAsset({
      images: [
        { name: "晏燎_练气期_三视图_v1", filePath: "role/a1.png", url: "media://a1" },
        { name: "晏燎_筑基期_三视图_v2", filePath: "role/a2.png", url: "media://a2" },
        { name: "晏燎_练气期_正视图_v1", filePath: "role/a3.png", url: "media://a3" },
        { name: "主图", filePath: "role/a5.png", url: "media://a5" },
      ],
    });
  }

  it("点节内首张(多视图 v1):序列=该节图集,initial=节内局部序 0", () => {
    renderDialog(typedRoleAsset());

    fireEvent.click(screen.getByRole("button", { name: "全屏预览 晏燎_练气期_三视图_v1" }));

    const modal = screen.getByTestId("asset-preview-modal");
    expect(modal.getAttribute("data-urls")).toBe("media://a1,media://a2,media://a3");
    expect(modal.getAttribute("data-initial-index")).toBe("0");
  });

  it("点节内次张(多视图 v2,全局位 1):initial=节内局部序 1(根除全局下标错位)", () => {
    renderDialog(typedRoleAsset());

    fireEvent.click(screen.getByRole("button", { name: "全屏预览 晏燎_筑基期_三视图_v2" }));

    const modal = screen.getByTestId("asset-preview-modal");
    expect(modal.getAttribute("data-urls")).toBe("media://a1,media://a2,media://a3");
    expect(modal.getAttribute("data-initial-index")).toBe("1");
  });

  it("点节内三张(正视图,10-25 并入多视图):initial=节内局部序 2", () => {
    renderDialog(typedRoleAsset());

    fireEvent.click(screen.getByRole("button", { name: "全屏预览 晏燎_练气期_正视图_v1" }));

    const modal = screen.getByTestId("asset-preview-modal");
    expect(modal.getAttribute("data-urls")).toBe("media://a1,media://a2,media://a3");
    expect(modal.getAttribute("data-initial-index")).toBe("2");
  });

  it("点早期未分类节图:序列=仅该节图集", () => {
    renderDialog(typedRoleAsset());

    fireEvent.click(screen.getByRole("button", { name: "全屏预览 主图" }));

    const modal = screen.getByTestId("asset-preview-modal");
    expect(modal.getAttribute("data-urls")).toBe("media://a5");
    expect(modal.getAttribute("data-initial-index")).toBe("0");
  });

  it("scene 单节(非角色轨):预览序列=全展示序,行为不变", () => {
    renderDialog(roleAsset({
      type: "scene",
      images: [
        { name: "山门远景", filePath: "scene/s1.png", url: "media://s1" },
        { name: "山门近景", filePath: "scene/s2.png", url: "media://s2" },
      ],
    }));

    fireEvent.click(screen.getByRole("button", { name: "全屏预览 山门近景" }));

    const modal = screen.getByTestId("asset-preview-modal");
    expect(modal.getAttribute("data-urls")).toBe("media://s1,media://s2");
    expect(modal.getAttribute("data-initial-index")).toBe("1");
  });
});

describe("StudioAssetDetailView · 批3(10-24):一键补缺顺序队列交互", () => {
  /** 多视图✓ 人脸✓ 在场 → 队列计划=[无衣物定妆, 人物海报, 表情差分](核心节序)。 */
  function partiallyCompleteRole(): StudioAssetSummary {
    return roleAsset({
      images: [
        { name: "晏燎_练气期_三视图_v1", filePath: "role/a1.png", url: "media://a1" },
        { name: "晏燎_练气期_人脸_2026年10月21日", filePath: "role/a4.png", url: "media://a4" },
      ],
    });
  }

  it("一键补缺:缺失核心型按节序顺序派发(型驱动路+表情差分既有路),逐型完成落库", async () => {
    mocks.typeShot.mockImplementation(async (task: { kind: string }) => ({
      phase: "done",
      imageLocalPath: `local-image://characters/${task.kind}.png`,
    }));
    mocks.expressionSheet.mockResolvedValue({ phase: "done", imageLocalPath: "local-image://characters/expression.png" });
    // 10-25 用户令(派生流水线):表情差分锚「无衣物定妆图」——收编尾段桥 get 回填的
    // 图集须含定妆图(真实链 get 返回更新后资产)。渐进桩:首次(弹窗装载)=原
    // partial 态;其后(逐型收编后)=含定妆图态,否则表情守卫拒发断队列
    let getCalls = 0;
    mocks.get.mockImplementation(async () => {
      getCalls += 1;
      const base = partiallyCompleteRole();
      if (getCalls <= 1) return base;
      return {
        ...base,
        images: [
          ...base.images ?? [],
          { name: "玄止_无衣物定妆_2026年10月25日", filePath: "role/fb.png", url: "media://fb" },
        ],
      };
    });

    renderDialog(partiallyCompleteRole());
    fireEvent.click(screen.getByRole("button", { name: "一键生图" }));

    await waitFor(() => {
      expect(mocks.typeShot).toHaveBeenCalledTimes(2);
      expect(mocks.expressionSheet).toHaveBeenCalledTimes(1);
    });
    // 派发型名=队列计划(route 分流:无衣物定妆/人物海报走型驱动件)
    expect(mocks.typeShot.mock.calls.map(([task]) => task.kind)).toEqual(["无衣物定妆", "人物海报"]);
    // 顺序队列:无衣物定妆 → 人物海报 → 表情差分(invocationCallOrder 钉序)
    const [firstShot, secondShot] = mocks.typeShot.mock.invocationCallOrder;
    const [expressionCall] = mocks.expressionSheet.mock.invocationCallOrder;
    expect(firstShot).toBeLessThan(secondShot);
    expect(secondShot).toBeLessThan(expressionCall);
    // 逐型完成落库(写回资产库主图位)
    expect(mocks.saveImageToLibrary).toHaveBeenCalledTimes(3);
  });

  it("队列失败即停:首型失败后后续型零派发(Phase1 队列策略,候 Round 3 裁定)", async () => {
    mocks.typeShot.mockResolvedValue({ phase: "failed", error: "引擎不在驾" });

    renderDialog(partiallyCompleteRole());
    fireEvent.click(screen.getByRole("button", { name: "一键生图" }));

    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));
    // 失败即停:第二型/表情差分路零派发
    expect(mocks.typeShot).toHaveBeenCalledTimes(1);
    expect(mocks.expressionSheet).not.toHaveBeenCalled();
    expect(mocks.saveImageToLibrary).not.toHaveBeenCalled();
  });

  it("节头生成钮直达:点「生成无衣物定妆」派发型驱动路(型名单一参数)", async () => {
    mocks.typeShot.mockResolvedValue({ phase: "done", imageLocalPath: "local-image://characters/fullbody.png" });

    renderDialog(roleAsset({
      images: [{ name: "主图", filePath: "role/main.png", url: "media://main" }],
    }));
    fireEvent.click(screen.getByRole("button", { name: "生成无衣物定妆" }));

    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));
    expect(mocks.typeShot.mock.calls[0][0]).toMatchObject({
      assetId: "role-1",
      assetName: "玄止",
      kind: "无衣物定妆",
      // 10-25 用户令:定妆 t2i 化——无参考图参(主体句+型层承载)
      referenceImage: undefined,
    });
  });

  // 1121 灯箱僵死根修:灯箱开着的瞬间生成完成,结果弹窗(R5 自动弹)原先开在
  // 灯箱(z=2^31)之下不可见——灯箱 X 关掉后结果弹窗顶上视觉同态,其 X 在弹窗
  // 右上而非屏幕角落,用户点原角落落空=「点X还是无法关闭」实录根因。
  // 修后转移:outcome 落地 + 灯箱 open → 灯箱即闭,结果弹窗成唯一前景。
  it("灯箱中生成完成:结果弹窗落地即夺前景,灯箱自动闭(不叠不可见双层)", async () => {
    let resolveShot: (value: { phase: string; imageLocalPath: string }) => void = () => {};
    mocks.typeShot.mockImplementation(
      () => new Promise((resolve) => { resolveShot = resolve; }),
    );
    renderDialog(roleAsset({
      images: [{ name: "主图", filePath: "role/main.png", url: "media://main" }],
    }));

    fireEvent.click(screen.getByRole("button", { name: "生成无衣物定妆" }));
    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));

    // 生成在途时开灯箱(全屏预览钮;harness 里 MediaPreviewModal 为 asset-preview-modal 桩)
    fireEvent.click(screen.getByRole("button", { name: /^全屏预览/ }));
    expect(screen.getByTestId("asset-preview-modal")).toBeTruthy();

    // 生成完成(结果弹窗自动弹):灯箱必须即闭,结果弹窗可见
    await act(async () => {
      resolveShot({ phase: "done", imageLocalPath: "local-image://characters/fullbody.png" });
    });
    await waitFor(() => {
      expect(screen.queryByTestId("asset-preview-modal")).toBeNull();
      expect(screen.getByText(/生成结果 · 无衣物定妆/)).toBeTruthy();
    });
  });

  // 1121 换靶串台根修:同宿主直换资产(script tab 点行 B:同实例换 prop,无 key
  // 无卸载,Layout hidden 保活)后,A 会话的五路生成相位+busyTarget 不得残留进
  // B 宿主(busyKey 无资产维,section:<kind> 跨资产同名命中→B 挂 A 的 spinner)。
  it("换靶清残留:A 在途(typeShot 恒 pending)时同宿主直换 B,B 的生成钮零 spinner/零「生成中…」/可点", async () => {
    // 桩恒 pending:避开 A 尾部 setter 窗口(评审口径——此测只锁「换靶瞬间的显示
    // 残留」,A 在途任务走完 finally 自清属另一层)
    mocks.typeShot.mockImplementation(() => new Promise(() => {}));

    const view = renderDialog(roleAsset({
      images: [{ name: "主图", filePath: "role/main.png", url: "media://main" }],
    }));
    fireEvent.click(screen.getByRole("button", { name: "生成无衣物定妆" }));
    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));

    // 同宿主换靶:id 变更触发 [asset?.id] reset effect
    rerenderWithAsset(view, roleAsset({
      id: "role-2",
      name: "独孤剑尘",
      images: [{ name: "主图", filePath: "role/b-main.png", url: "media://b-main" }],
    }));

    // B 的节头钮:回原名(残留态显「生成中…」)、可点、零 spinner
    const button = screen.getByRole("button", { name: "生成无衣物定妆" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByRole("button", { name: "生成中…" })).toBeNull();
  });

  // 1121 换靶串台根治(尾部写收口):A 在途任务在换靶后才落账(失败),其尾部
  // 相位/文案/失败持久态写全部对 B 宿主 no-op——B 节头钮恒空闲名可点,零
  // 「生成失败/生成完成/生成中…」闪现(旧形态:A 的 done/failed setter 无资产
  // 守卫,直接闪上 B;hostGuarded 包装=12 lane setter 单点收口)。
  it("换靶尾部写收口:A 在途任务换靶后失败落账,B 零失败闪现(钮恒空闲名)", async () => {
    let resolveA: (value: { phase: string; error?: string }) => void = () => {};
    mocks.typeShot.mockImplementation(
      () => new Promise((resolve) => { resolveA = resolve; }),
    );
    const view = renderDialog(roleAsset({
      images: [{ name: "主图", filePath: "role/main.png", url: "media://main" }],
    }));
    fireEvent.click(screen.getByRole("button", { name: "生成无衣物定妆" }));
    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));

    rerenderWithAsset(view, roleAsset({
      id: "role-2",
      name: "独孤剑尘",
      images: [{ name: "主图", filePath: "role/b-main.png", url: "media://b-main" }],
    }));

    // A 换靶后才失败落账:尾部 failed 相位/文案/typeShotFailure 全 no-op 于 B
    await act(async () => {
      resolveA({ phase: "failed", error: "A-asset-failure" });
    });

    const button = screen.getByRole("button", { name: "生成无衣物定妆" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.querySelector(".animate-spin")).toBeNull();
    expect(button.textContent).not.toMatch(/生成失败|生成完成|生成中/);
    expect(screen.queryByRole("button", { name: "生成失败" })).toBeNull();
  });

  // 1121 测试加固(AC4 行为级锁):既有 §10.3 计数断言只数 setBusyTarget?.(null)
  // 在源码出现 6 次、不验位置——把某条链的清零从 finally 挪进成功支,计数不变仍
  // 6,「失败必复原」失守无告警(preview-pane.test 的 AC4 是手动喂 busyTarget={null}
  // 的 rerender,不驱动真实 finally 链)。本用例从真实失败路锁行为:finally 清零
  // 必须真的发生。主锚=(b) 零 spinner/零「生成中…」;(a)(c) 为回归补面(变异
  // 下 failed 非运行态,disabled 本就 false、相位闸本就开放,无判别力)。
  it("AC4 行为锁:按型出图失败后 busyTarget 被 finally 清——钮不滞留「生成中…」,失败反馈不禁点,可再发车", async () => {
    renderDialog(roleAsset({
      images: [{ name: "主图", filePath: "role/main.png", url: "media://main" }],
    }));
    fireEvent.click(screen.getByRole("button", { name: "生成无衣物定妆" }));

    // beforeEach 默认失败桩({phase:"failed",error:"stub-fail"}):走失败路+finally
    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(1));

    // 主锚(b):busyTarget 已被 finally 清——全 document 零 spinner、零「生成中…」钮
    // 1221 加固:等「桩被调用」不够——finally 清忙态在其后的微任务里,这次重渲染排在
    // setImmediate;慢 runner 上测试先于它继续,读到的还是「生成中…」的旧界面。等结果本身。
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "生成中…" })).toBeNull();
      expect(document.querySelectorAll(".animate-spin").length).toBe(0);
    });

    // 补面(a):1121 失败红态(节头钮+占位 CTA 两颗)不禁点
    const region = screen.getByRole("region", { name: "无衣物定妆" });
    const failedButtons = within(region).getAllByRole("button", { name: "生成失败" }) as HTMLButtonElement[];
    expect(failedButtons.length).toBe(2);
    for (const failedButton of failedButtons) {
      expect(failedButton.disabled).toBe(false);
    }

    // 补面(c):再点可发起(失败相位不拦新任务,第 2 次派发)
    fireEvent.click(failedButtons[0]);
    await waitFor(() => expect(mocks.typeShot).toHaveBeenCalledTimes(2));
  });
});
