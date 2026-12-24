// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiManager } from "@/lib/ai/ai-manager";
import { evaluateNarrativeReadiness } from "@/lib/studio/daojie-narrative-fidelity";
import { narrativeContextOf, readNarrativeSource } from "@/stores/studio/agent-work-slice";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useScriptStageActions } from "./useScriptStageActions";
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: { textStream: vi.fn() } }));
vi.mock("@/lib/studio/source-memory", () => ({ readSourceMemoryActionContext: vi.fn(async () => ({ success: true, context: "设定" })) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
const initialStudio = useStudioStore.getState();
const initialProject = useProjectStore.getState();
const chapter = { id: "c1", index: 1, title: "章", sourceText: "原话：等我问完，铃声才停。", importedAt: 1, revision: 1 };
const output = "# 道劫 EP1：问铃\n# 范围与目标：问铃 | 时长：0.5分钟\n# 已确定要求：未设\n\n## 剧情梗概\n保留问铃原话。\n\n1 地点未定 时段未定/内外未定 ·约30秒\n人物：未署名说话者\n镜头1：未署名说话者：等我问完，铃声才停。\n\n## 改编追踪\n| 原文位置 | 是否采用 | 视听表达 | 待确认 |\n| 原话 | 是 | 保留原句，不另演停铃 | 说话者身份未定 |";
const checks = { facts: true, chronology: true, dialogue: true, stageBoundary: true, visibleCharacters: true };
// 双向信封(生产必带协议):证据按引文目录的索引写,另带分类表与原文去向表。
const supported = (outputQuoteIndex: number, reason: string) => ({ outputQuoteIndex, sourceQuoteIndex: 0, sourceKind: "chapter", supported: true, reason });
const evidence = {
  facts: [supported(7, "只呈现原话，未新增问完或停铃的实际动作")],
  chronology: [supported(7, "保留原话问完后才停铃的关系，未提前演出停铃")],
  dialogue: [supported(7, "原话逐字保留，无新增OS或改写")],
  stageBoundary: [supported(7, "剧本把原话落实为可拍的说话场景")],
  visibleCharacters: [supported(6, "原文未署名，保留说话者身份待定")],
};
const classifications = [{ outputQuoteIndex: 7, kind: "physical_fact" }, { outputQuoteIndex: 6, kind: "identity" }];
const preserved = { sourceStart: 0, sourceEnd: 13, category: "fact", importance: "ordinary", disposition: "preserved", medium: "dialogue", knowledgeAttributionChanged: false, outputQuoteIndexes: [7], reason: "原话逐字保留" };
/** 「等我问完」这个条件被整段遗漏:重要主张,成一条待裁项 source:0:3:7:omitted。 */
const omitted = { sourceStart: 3, sourceEnd: 7, category: "motivation", importance: "important", disposition: "omitted", medium: "none", knowledgeAttributionChanged: false, outputQuoteIndexes: [], reason: "稿中没有承载「等我问完」这个条件" };
const envelope = (patch: Record<string, unknown> = {}) => JSON.stringify({
  protocolVersion: "bidirectional-v1", stage: "script", passed: true, checks, classifications, evidence, findings: [],
  sourceDispositions: [{ sourceQuoteIndex: 0, claims: [preserved] }], ...patch,
});
const pass = envelope();
const candidate = envelope({ sourceDispositions: [{ sourceQuoteIndex: 0, claims: [preserved, omitted] }] });
const save = vi.fn<(...args: unknown[]) => string>(() => "work1");
const drafts = () => useStudioStore.getState().agentWorkData.filter((item) => item.key === "scriptDraft");
/** 最新剧本稿的就绪判定,上下文与 slice 用同一个读取器。 */
const readinessOf = () => evaluateNarrativeReadiness(narrativeContextOf(readNarrativeSource(useStudioStore.getState(), useProjectStore.getState().activeProjectId ?? ""), "c1"), drafts().at(-1));
/** 条目列表照 ScriptTab 的做法订阅 store:保存之后钩子拿到的是新条目,不是渲染时的快照。 */
function renderActions(saveAction: Parameters<typeof useScriptStageActions>[0]["saveAgentWorkData"] = save) {
  return renderHook(() => useScriptStageActions({
    workflowConfig: useStudioStore.getState().workflowConfig, manualCatalog: {}, projectName: "测试", novelChapterCount: 1, novelChapters: [chapter],
    agentWorkData: useStudioStore((state) => state.agentWorkData), saveAgentWorkData: saveAction,
  }));
}
/** 候审与重审的用例走真实 store 的保存动作,才断言得到真实条目身份与元信息。 */
const renderRealActions = () => renderActions(useStudioStore.getState().saveAgentWorkData);
beforeEach(() => {
  vi.mocked(aiManager.textStream).mockReset(); save.mockClear();
  useProjectStore.setState({ activeProjectId: "p1" });
  useStudioStore.setState({ ...initialStudio, novelChapters: [chapter], agentWorkData: [], activeChapterId: "c1", workflowConfig: { ...initialStudio.workflowConfig, directorManualId: "Daojie_xianxia" } });
});
afterEach(() => { cleanup(); useStudioStore.setState(initialStudio, true); useProjectStore.setState(initialProject, true); });
describe("道劫剧本真实hook写回边界", () => {
  it.each(["{}", "审核通过", ""])('审核无效保持上一有效稿: %s', async (text) => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockResolvedValueOnce({ success: true, text });
    const { result } = renderActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(save.mock.calls.some(([key]) => key === "scriptDraft")).toBe(false);
    expect(save).toHaveBeenCalledWith("supervisionReport", expect.stringContaining(output), "c1", expect.anything());
  });
  it("完整协议的时序拒绝保留语义理由，不能只因schema无效拒写", async () => {
    const outputQuote = "铃声先停，随后才问。";
    const rejectedOutput = output.replace("## 改编追踪", `镜头2：${outputQuote}\n\n## 改编追踪`);
    const reason = "原话要求问完才停铃，新增动作把停铃提前";
    const rejection = envelope({
      passed: false, checks: { ...checks, chronology: false },
      classifications: [...classifications, { outputQuoteIndex: 8, kind: "physical_fact" }],
      evidence: { ...evidence, chronology: [...evidence.chronology, { ...supported(8, reason), supported: false }] },
      findings: [{ dimension: "chronology", outputQuoteIndex: 8, sourceQuoteIndex: 0, reason }],
    });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: rejectedOutput }).mockResolvedValueOnce({ success: true, text: rejection });
    const { result } = renderActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save.mock.calls.some(([key]) => key === "scriptDraft")).toBe(false);
    const report = save.mock.calls.find(([key]) => key === "supervisionReport")?.[1] as string;
    expect(report.split("\n\n")[1]).toContain(reason);
    expect(report).toContain(rejectedOutput);
  });
  it.each(["failure", "throw"])("审核传输%s保留上一有效稿且不重试", async (failure) => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockImplementationOnce(async () => {
      if (failure === "throw") throw new Error("超时");
      return { success: false, error: "断网" };
    });
    const { result } = renderActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save.mock.calls.some(([key]) => key === "scriptDraft")).toBe(false);
    expect(save).toHaveBeenCalledWith("supervisionReport", expect.stringContaining(output), "c1", expect.anything());
  });
  it("审核期间占锁，通过才写回，第二次点击不增加调用", async () => {
    let resolveReview!: (value: { success: boolean; text: string }) => void;
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockImplementationOnce(() => new Promise((resolve) => { resolveReview = resolve; }));
    const { result } = renderActions();
    let pending!: Promise<void>;
    await act(async () => { pending = result.current.handleScriptStage("scriptDraft", chapter); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    await act(async () => { resolveReview({ success: true, text: pass }); await pending; });
    expect(save).toHaveBeenCalledWith("scriptDraft", output, "c1", expect.anything());
    expect(result.current.scriptStreaming).toBeNull();
  });
  it.each(["project", "source", "draft"])("审核期间%s变化，连报告都不跨项目/版本写回", async (change) => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockImplementationOnce(async () => {
      if (change === "project") useProjectStore.setState({ activeProjectId: "p2" });
      if (change === "source") useStudioStore.setState({ novelChapters: [{ ...chapter, sourceText: "新原文" }] });
      if (change === "draft") useStudioStore.setState({ agentWorkData: [{ id: "new", key: "scriptDraft", episodeId: "c1", data: "人工新版", createdAt: 2, updatedAt: 2 }] });
      return { success: true, text: pass };
    });
    const { result } = renderActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  });
  it("其他题材不增加审核请求", async () => {
    useStudioStore.setState({ workflowConfig: { ...initialStudio.workflowConfig, directorManualId: "other" } });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output });
    const { result } = renderActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("scriptDraft", output, "c1", expect.anything());
  });

  it("重要遗漏的稿以候审身份保存:带保真记录与裁定项,判定为待裁,不是就绪", async () => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockResolvedValueOnce({ success: true, text: candidate });
    const { result } = renderRealActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(drafts()).toHaveLength(1);
    expect(drafts()[0]).toMatchObject({ data: output, episodeId: "c1", narrativeFidelity: { audit: { decisionItems: [{ itemId: "source:0:3:7:omitted" }] }, decisions: [] } });
    expect(readinessOf()).toMatchObject({ state: "blocked", code: "pending", items: [{ itemId: "source:0:3:7:omitted", status: "pending" }] });
  });
  it("审核通过的稿保存后附着保真记录,判定为就绪", async () => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockResolvedValueOnce({ success: true, text: pass });
    const { result } = renderRealActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    expect(drafts()[0]?.narrativeFidelity).toMatchObject({ audit: { decisionItems: [] }, decisions: [] });
    expect(readinessOf().state).toBe("ready");
  });
  it("重审绑定发起时捕获的那条稿与原文:手工编辑出的新稿不继承旧审核与裁定,重审记录落在同一条稿上", async () => {
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: output }).mockResolvedValueOnce({ success: true, text: pass });
    const { result } = renderRealActions();
    await act(async () => { await result.current.handleScriptStage("scriptDraft", chapter); });
    const reviewed = drafts()[0];
    const edited = `${output}\n（手工改过）`;
    let editedId = "";
    await act(async () => { editedId = useStudioStore.getState().saveAgentWorkData("scriptDraft", edited, "c1"); });
    const entryOf = (id: string) => useStudioStore.getState().agentWorkData.find((item) => item.id === id);
    expect(entryOf(editedId)?.narrativeFidelity).toMatchObject({ audit: null, decisions: [] });
    expect(readinessOf()).toMatchObject({ state: "blocked", code: "unreviewed" });
    vi.mocked(aiManager.textStream).mockResolvedValueOnce({ success: true, text: candidate }).mockResolvedValueOnce({ success: true, text: "审核意见" });
    await act(async () => { await result.current.handleStageReview("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(4);
    const request = JSON.parse(vi.mocked(aiManager.textStream).mock.calls[2][0].messages[1].content);
    expect(request).toMatchObject({ outputToReview: edited, sourceText: chapter.sourceText });
    expect(entryOf(editedId)?.narrativeFidelity).toMatchObject({ audit: { decisionItems: [{ itemId: "source:0:3:7:omitted" }] } });
    expect(entryOf(reviewed.id)).toBe(reviewed);
  });
  it.each(["project", "source", "draft"])("重审期间%s变化:记录不附着,连报告都不写回", async (change) => {
    let id = "";
    await act(async () => { id = useStudioStore.getState().saveAgentWorkData("scriptDraft", output, "c1"); });
    vi.mocked(aiManager.textStream).mockImplementationOnce(async () => {
      if (change === "project") useProjectStore.setState({ activeProjectId: "p2" });
      if (change === "source") useStudioStore.setState({ novelChapters: [{ ...chapter, sourceText: "新原文" }] });
      if (change === "draft") useStudioStore.getState().saveAgentWorkData("scriptDraft", `${output}\n又改了`, "c1");
      return { success: true, text: candidate };
    });
    const { result } = renderRealActions();
    await act(async () => { await result.current.handleStageReview("scriptDraft", chapter); });
    expect(aiManager.textStream).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().agentWorkData.some((item) => item.key === "supervisionReport")).toBe(false);
    expect(useStudioStore.getState().agentWorkData.find((item) => item.id === id)?.narrativeFidelity).toMatchObject({ audit: null });
  });
});
