// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, act, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";
import { ScriptTab } from "./ScriptTab";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import {
  evaluateNarrativeReadiness,
  narrativeDraftFingerprint,
  narrativeSourceFingerprint,
} from "@/lib/studio/daojie-narrative-fidelity";
import type { AgentWorkData } from "@/types/studio";

// MdPreview/MdEditor 在 jsdom 里不可靠,用最小替身(值展示);编辑替身另带一个文本域,
// 让用例能改写编辑器里的值(经同一个 onChange)
vi.mock("md-editor-rt", () => ({
  MdPreview: ({ modelValue }: { modelValue: string }) => (
    <div data-testid="md-preview">{modelValue}</div>
  ),
  MdEditor: ({ modelValue, onChange }: { modelValue: string; onChange?: (value: string) => void }) => (
    <div data-testid="md-editor">
      {modelValue}
      <textarea
        data-testid="md-editor-input"
        value={modelValue}
        onChange={(event) => onChange?.(event.target.value)}
      />
    </div>
  ),
}));

(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// cmdk 首项选中/键盘导航的高亮 effect 调 scrollIntoView,jsdom 未实现该 API,补最小桩
Element.prototype.scrollIntoView ??= function scrollIntoViewStub() {};

(globalThis as any).matchMedia ??= () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});

afterEach(cleanup);

describe("ScriptTab", () => {
  it("prompts for novel import before script generation", () => {
    render(
      <ScriptTab
        novelChapters={[]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    expect(
      screen.getByText(
        "请先在「小说导入」导入章节（建议先做事件分析），再来这里逐章生成剧本。",
      ),
    ).toBeTruthy();
  });

  it("provides script sub-stage tabs inline in the tab body (header actions retired)", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    expect(source).not.toContain("setHeaderActions");
    expect(source).toContain("SCRIPT_STAGES.map");
    expect(source).not.toContain('<div className="flex gap-1 border-b border-border">');
  });

  it("keeps script markdown previews tied to the active theme", () => {
    const tabSource = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );
    expect(tabSource).toContain("useThemeStore");
    expect(tabSource).toContain("theme={theme}");
    expect(tabSource).not.toContain('theme="dark"');
  });

  it("lays out script stage controls as horizontal buttons with one full-width detail panel", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    expect(source).toContain("script-stage-control-tabs");
    expect(source).toContain("script-stage-control-tabs flex flex-wrap gap-2 border-b");
    expect(source).toContain("flex min-h-[640px] w-full flex-1 flex-col pb-5");
    expect(source).toContain("script-stage-detail-panel flex min-h-[520px] w-full flex-1");
    expect(source).toContain("setActiveControl");
    expect(source).toContain("事件");
    expect(source).toContain("Skill 手册名字");
    expect(source).toContain("AI提示词");
    expect(source).toContain("一键生成");
    expect(source).toContain("审核");
    expect(source).toContain("script-stage-control-active");
    expect(source).not.toContain("xl:grid-cols-[1.15fr_1fr_1.25fr_0.85fr_0.85fr]");
    expect(source).not.toContain("发送内容（上下文）");
    expect(source).not.toContain("事件（本章）");
  });

  it("renders script reference documents as markdown previews instead of raw text blocks", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    expect(source).toContain("renderMarkdownPreview");
    expect(source).toContain("eventMarkdown");
    expect(source).toContain("skillMarkdown");
    expect(source).toContain("promptMarkdown");
    expect(source).toContain("script-stage-markdown-preview h-full min-h-0 w-full");
    expect(source).toContain("md-editor-preview-transparent");
    expect(source).not.toContain("script-stage-markdown-preview min-h-0 w-full overflow-auto rounded-md border");
    expect(source).not.toContain("bg-background/70 p-5 text-sm leading-7 shadow-inner");
    expect(source).not.toContain("<pre className=");
  });

  it("sends the hook-built full prompt with source memory and previews the same content", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    expect(source).toContain("previewStageUserMessage");
    // 未编辑时不再把 ScriptTab 本地构建当 override 传下去,hook 的完整构建(含导演偏好/原著圣经)生效
    expect(source).not.toContain("userDraft ?? standardMessages.user");
    expect(source).toContain("chapter,\n                        userDraft,");
    expect(source).toContain("原著圣经");
    expect(source).toContain("导演偏好");
    expect(source).toContain("livePrompt");
  });

  it("shows generated stage content with self-check metrics in the generate panel", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    const generateStart = source.indexOf('activeControl === "generate"');
    const generateEnd = source.indexOf('activeControl === "review"', generateStart);
    const generatePanel = source.slice(generateStart, generateEnd);

    expect(source).toContain("generatedMarkdown");
    expect(generatePanel).toContain("renderMarkdownPreview(generatedMarkdown");
    expect(generatePanel).toContain("AI审核生成");
    expect(generatePanel).toContain("useReviewFeedback: true");
    expect(generatePanel).toContain("useReviewFeedback: false");
    // G38 一键生成自释锁:aria-label 须含可见文本「一键生成」(WCAG 2.5.3)+ 不走修订自释
    expect(generatePanel).toContain('aria-label="一键生成：按改编模式重新生成(不走修订)"');
    expect(generatePanel).toContain("props.runStage(");
    expect(generatePanel).toContain('target: "output"');
    // R6:自检指标框随被度量草稿迁入一键生成页(prompt 页不再持有)
    expect(generatePanel).toContain("script-self-check");
    expect(source).toContain('activeControl === "review"');
  });

  it("shows only review results in the review panel", () => {
    const source = readFileSync(
      "frontend/components/panels/studio/ScriptTab.tsx",
      "utf8",
    );

    const reviewStart = source.indexOf('activeControl === "review"');
    const reviewEnd = source.indexOf("</section>", reviewStart);
    const reviewPanel = source.slice(reviewStart, reviewEnd);

    expect(source).toContain("reviewMarkdown");
    expect(reviewPanel).toContain("renderMarkdownPreview(reviewMarkdown");
    expect(reviewPanel).toContain("props.runReview(");
    expect(reviewPanel).toContain('target: "review"');
  });


  // 1011 thinking 进流:流式思考预览区——思考期弱化展示,正文开始后折叠,空思考零占位
  it("renders the streaming thinking preview above the output while the body has not started", () => {
    const chapter = {
      id: "ch-think",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={{ key: "scriptDraft" as const, scopeId: "ch-think", text: "", thinking: "先想清楚章节主线……" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    expect(screen.getByText("AI 思考中…")).toBeTruthy();
    expect(screen.getByText("先想清楚章节主线……")).toBeTruthy();
  });

  it("collapses the thinking preview once body text starts and keeps it expandable", () => {
    const chapter = {
      id: "ch-think2",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={{ key: "scriptDraft" as const, scopeId: "ch-think2", text: "# 剧本\n\n正文增量", thinking: "思考完毕" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    // 正文已开始:思考区折叠为入口(带字数),内容不再直接可见
    expect(screen.getByRole("button", { name: /AI 思考过程（4 字）/ })).toBeTruthy();
    expect(screen.queryByText("思考完毕")).toBeNull();

    // 手动展开后可回看
    fireEvent.click(screen.getByRole("button", { name: /AI 思考过程/ }));
    expect(screen.getByText("思考完毕")).toBeTruthy();
  });

  it("keeps zero footprint for the thinking preview when no thinking has arrived", () => {
    const chapter = {
      id: "ch-think3",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={{ key: "scriptDraft" as const, scopeId: "ch-think3", text: "" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    expect(screen.queryByText("AI 思考中…")).toBeNull();
    expect(screen.queryByText(/AI 思考过程/)).toBeNull();
  });

  // R4/G9:一键生成页只读展示确定性自检指标 flags(有超标列条目;全达标显示「自检通过」)
  // R6(10-13):随被度量草稿迁至一键生成页,与产出同屏
  it("renders the deterministic self-check flags for the generated script draft", () => {
    const chapter = {
      id: "ch-check",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };
    const draft = [
      "# 测试 EP01：x",
      "# 范围与目标：x | 时长：3分钟",
      "# 已确定要求：x/16:9横屏/x",
      "",
      "1-1 场 晨/外", // 缺 ·约N秒 → flag
      "人物：甲",
      "",
      "△动作。",
      "OS（甲）：甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌", // 21 字 > 20 → 超长句 flag
    ].join("\n");

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-check", data: draft, createdAt: 1, updatedAt: 1 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    expect(screen.getByText(/缺·约N秒标注/)).toBeTruthy();
    expect(screen.getByText(/超长句 1 条/)).toBeTruthy();
    expect(screen.queryByText(/自检通过/)).toBeNull();
  });

  it("renders 自检通过 when the script draft has no flagged metrics", () => {
    const chapter = {
      id: "ch-pass",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };
    const draft = [
      "# 测试 EP01：x",
      "# 范围与目标：x | 时长：1分钟",
      "# 已确定要求：x/16:9横屏/x",
      "",
      "1-1 场 晨/外 ·约60秒",
      "人物：甲",
      "",
      "△动作。",
      "甲：你来啦！",
    ].join("\n");

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-pass", data: draft, createdAt: 1, updatedAt: 1 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary="## 项目信息\n单集参考时长：1分钟\n目标画幅：16:9"
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    expect(screen.getByText(/自检通过/)).toBeTruthy();
  });

  // R6:流式守卫——生成中(store 旧稿仍在,自检指标非 null)不得展示旧稿指标误导;
  // 一键生成页流式期 script-self-check 零占位,流结束(isStreaming=false)后恢复
  it("hides the self-check metrics on the generate panel while streaming (R6)", () => {
    const chapter = {
      id: "ch-r6-stream",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          // 旧稿仍在 store:selfCheckMetrics 非 null——无守卫时旧稿指标会照常渲染
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-r6-stream", data: "# 已有旧稿", createdAt: 1, updatedAt: 1 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={{ key: "scriptDraft" as const, scopeId: "ch-r6-stream", text: "# 新稿增量" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));

    expect(screen.queryByTestId("script-self-check")).toBeNull();
  });

  // R1/G8→F3 迁移:预览/标注/摘要统一按「一键生成=非修订」口径——标注不再随审核态变化,
  // 已有剧本(无论有无审核问题)恒标小说改编;修订入口只剩「AI审核生成」按钮(判定走 reviseMode)
  it("labels the chapter mode from chapter data regardless of review state (F3 non-revision footing)", () => {
    const chapter = {
      id: "ch-mode",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    const { rerender } = render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-mode", data: "# 已有剧本", createdAt: 1, updatedAt: 1 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));
    expect(screen.getByText(/本章判定：小说改编 → 已注入改编方法文档/)).toBeTruthy();
    expect(screen.queryByText(/修订模式/)).toBeNull();

    // 有审核问题(🔴,且晚于剧本=新鲜)→ 预览口径仍非修订:标注恒改编态(F3)
    rerender(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-mode", data: "# 已有剧本", createdAt: 1, updatedAt: 1 },
          { id: "w2", key: "scriptDraftReview" as const, episodeId: "ch-mode", data: "🔴 台词超长", createdAt: 2, updatedAt: 2 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );
    expect(screen.getByText(/本章判定：小说改编 → 已注入改编方法文档/)).toBeTruthy();
    expect(screen.queryByText(/修订模式/)).toBeNull();
  });

  // F3:预览与实发一致——「一键生成」固定非修订,预览/摘要同口径;「AI审核生成」是唯一修订入口
  it("previews the prompt on the non-revision footing even when fresh review issues exist (F3)", async () => {
    const chapter = {
      id: "ch-f3-fresh",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };
    const previewMock = vi.fn(async () => null);

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-f3-fresh", data: "# 已有剧本", createdAt: 100, updatedAt: 100 },
          { id: "w2", key: "scriptDraftReview" as const, episodeId: "ch-f3-fresh", data: "🔴 台词超长", createdAt: 200, updatedAt: 200 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        previewStageUserMessage={previewMock}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    // 预览:按「一键生成」口径组装(useReviewFeedback=false),不因有审核问题切修订态
    await waitFor(
      () => expect(previewMock).toHaveBeenCalledWith("scriptDraft", chapter, { useReviewFeedback: false }),
      { timeout: 10000 },
    );
    expect(previewMock).not.toHaveBeenCalledWith("scriptDraft", chapter, { useReviewFeedback: true });
    // 标注/摘要:仍为改编态,不带「审核意见(修订模式)」
    expect(screen.getByText(/本章判定：小说改编 → 已注入改编方法文档/)).toBeTruthy();
    expect(screen.queryByText(/修订模式/)).toBeNull();

    // 「AI审核生成」入口可用(新鲜审核+未修复问题)
    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    const aiReviewButton = screen.getByRole("button", { name: "AI审核生成" }) as HTMLButtonElement;
    expect(aiReviewButton.disabled).toBe(false);
  });

  // F3:审核早于最新剧本(重新生成后的旧审核)→「AI审核生成」不带审核意见——入口禁用
  it("disables AI审核生成 when the review predates the latest script draft (F3)", () => {
    const chapter = {
      id: "ch-f3-stale",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w1", key: "scriptDraft" as const, episodeId: "ch-f3-stale", data: "# 新版剧本", createdAt: 300, updatedAt: 300 },
          { id: "w2", key: "scriptDraftReview" as const, episodeId: "ch-f3-stale", data: "🔴 台词超长", createdAt: 100, updatedAt: 100 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    const aiReviewButton = screen.getByRole("button", { name: "AI审核生成" }) as HTMLButtonElement;
    expect(aiReviewButton.disabled).toBe(true);
  });

  // F3:只读提示行——「AI审核生成」行为自释(语义 token,勿硬编码色)
  it("shows the read-only hint that AI审核生成 attaches the previous script and review (F3)", () => {
    const chapter = {
      id: "ch-f3-hint",
      index: 1,
      title: "第一章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    // 无审核态:禁用原因自释(可用态文案「AI审核生成时将附带…」由审核用例覆盖)
    expect(
      screen.getByText("AI审核生成需针对当前版本且含未修复问题的审核(重跑「审核」后可用)"),
    ).toBeTruthy();
  });

  // R4:摘要按实含列出——原创章(无 sourceText)实发零注入「本章正文」(script-planning.ts trim 守卫),
  // 未选导演包(directorContext="")实发零注入导演条目;摘要行不虚列(旧实现恒列属账实不符)
  it("omits 本章正文 and the director entry from the sent summary for an original chapter without a director package (R4)", () => {
    const chapter = {
      id: "ch-r4-original",
      index: 1,
      title: "第一章",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    const summary = screen.getByText(/含：/).textContent ?? "";
    expect(summary).not.toContain("本章正文");
    expect(summary).not.toContain("题材剧本规则");
    expect(summary).not.toContain("导演手法");
    // #6:空 config(manualContext="")实发零注入「## 项目信息」节,摘要不虚列「项目信息」
    // ——防 sentSummary 的 manualContext 条件守卫回退(恒列)无红灯
    expect(summary).not.toContain("项目信息");
    // 无 previewStageUserMessage(本地回退构建)不含「## 上一集剧本」节,摘要不虚列
    expect(summary).not.toContain("上一集剧本");
    // 摘要行其余项不受影响:章节条目仍在
    expect(summary).toContain("章节：第一章");
  });

  // R4:小说改编章 + 已选导演包 → 摘要列「本章正文」与「题材剧本规则」(标签对齐实发节标题,弃「导演手法」)
  it("lists 本章正文 and 题材剧本规则 in the sent summary for an adaptation chapter with a director package (R4)", () => {
    const chapter = {
      id: "ch-r4-adapt",
      index: 1,
      title: "第二章",
      sourceText: "正文……",
      importedAt: 1,
    };

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext="## 项目信息\n单集参考时长：1分钟"
        directorContext="## 题材剧本规则（测试道劫包）\n- 旁白腔规则"
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    const summary = screen.getByText(/含：/).textContent ?? "";
    expect(summary).toContain("本章正文");
    expect(summary).toContain("题材剧本规则");
    expect(summary).toContain("项目信息");
    expect(summary).not.toContain("导演手法");
  });

  // R4 收口(复审 low + 实含清单补全):「上一集剧本」条目按实含列出——实发链
  // useScriptStageActions 取前一章最新 scriptDraft 注入「## 上一集剧本」节
  // (script-planning.ts previousEpisodeScript 非空守卫);摘要守卫与 memoryMarkers
  // 同款(promptSource includes 节标题)。此处 mock previewStageUserMessage 返回
  // 含该节的完整 user 消息(与 hook 完整构建产出的节格式一致),锁摘要不漏列。
  it("lists 上一集剧本 in the sent summary when the live prompt contains the previous episode section (R4)", async () => {
    const chapters = [
      {
        id: "ch-r4-prev-ep1",
        index: 1,
        title: "第一章",
        sourceText: "前集正文……",
        importedAt: 1,
      },
      {
        id: "ch-r4-prev-ep2",
        index: 2,
        title: "第二章",
        sourceText: "本章正文……",
        importedAt: 2,
      },
    ];

    render(
      <ScriptTab
        novelChapters={chapters}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
        previewStageUserMessage={async () =>
          "## 本集信息（1 章 = 1 集）\n章节：第二章\n\n## 上一集剧本（仅用于衔接：承接其时间线与角色状态，禁止复述或改写其内容）\n前集剧本正文……"
        }
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    await waitFor(() => {
      const summary = screen.getByText(/含：/).textContent ?? "";
      expect(summary).toContain("上一集剧本");
    }, { timeout: 10000 });
  });
});

// G1(批1步骤3 RED,10-13-audit4-gen-chain):章选择装载接线——
// T1′ 打开可搜索选择器点选章节 → store.switchChapter 派发 + activeChapterId 翻转后触发钮文案跟随
// (1015 select→Popover+Command 换壳,T1 语义等价迁移:同一调用点同一形态)
// T5 判定回归(livefire9 形态):store 锚定章(ch2 带 sourceText=装载后态)→ 预览标改编 + 摘要含本章正文
describe("章选择装载接线(G1)", () => {
  // 前章=轻索引形态(窗口化瘦身后无 sourceText),目标章=装载后带正文的完整章
  const ch1Light = { id: "ch1", index: 1, title: "第一章", importedAt: 1 };
  const ch2Full = { id: "ch2", index: 2, title: "第二章", sourceText: "本章正文", importedAt: 2 };

  const makeProps = () => ({
    agentWorkData: [],
    saveAgentWorkData: vi.fn(),
    runStage: vi.fn(),
    runReview: vi.fn(),
    manualContext: "",
    directorContext: "",
    styleSummary: "",
    scriptStreaming: null,
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // 重置 store 章锚,防测试间污染(既有用例均在 activeChapterId=null 下跑)
    useStudioStore.setState({ activeChapterId: null });
  });

  it("T1′ 打开选择器点选章节,派发 useStudioStore.switchChapter,store 锚翻转后触发钮文案跟随", async () => {
    const switchSpy = vi.spyOn(useStudioStore.getState(), "switchChapter");
    const props = { novelChapters: [ch1Light, ch2Full], ...makeProps() };
    const { rerender } = render(<ScriptTab {...props} />);

    fireEvent.click(screen.getByTestId("chapter-select-trigger"));
    // 同上:选择器挂载等待给足负载余量
    await waitFor(
      () => expect(screen.getByTestId("chapter-select-input")).toBeTruthy(),
      { timeout: 10000 },
    );
    fireEvent.click(screen.getByRole("option", { name: "2. 第二章" }));
    expect(switchSpy).toHaveBeenCalledWith("ch2");

    // 装载完成的等价观察态:activeChapterId 翻转后重渲,触发钮文案跟随 store 真源(等价旧受控 value 跟随)
    useStudioStore.setState({ activeChapterId: "ch2" });
    rerender(<ScriptTab {...props} />);
    expect(screen.getByTestId("chapter-select-trigger").textContent).toContain(
      "2. 第二章",
    );
  });

  it("T5 store 锚定章(ch2 带 sourceText)时「AI提示词」页标「本章判定：小说改编…」且摘要含「本章正文」", () => {
    useStudioStore.setState({ activeChapterId: "ch2" });
    render(<ScriptTab novelChapters={[ch1Light, ch2Full]} {...makeProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    expect(screen.getByText(/本章判定：小说改编/)).toBeTruthy();
    const summary = screen.getByText(/含：/).textContent ?? "";
    expect(summary).toContain("本章正文");
  });
});

// 1015 可搜索章节选择器:select(全本 4125 项原生 popup 无搜索,livefire13 收据实证不可操作)
// → Popover+Command 组合。cmdk shouldFilter={false}(其内置过滤只对已渲染 Item 打分,与
// cap 窗口化互斥)+自写子串过滤(序号或标题)+exact-index-first 置顶(搜「2000」第2000章必在
// cap 内且第一)+cap=100(对齐 NovelChapterTable VISIBLE_BATCH=100 先例)。store 层零改。
describe("章选择·可搜索选择器(搜索/直达/cap/装载中)", () => {
  const makeProps = () => ({
    agentWorkData: [],
    saveAgentWorkData: vi.fn(),
    runStage: vi.fn(),
    runReview: vi.fn(),
    manualContext: "",
    directorContext: "",
    styleSummary: "",
    scriptStreaming: null,
  });
  const light = (i: number, title?: string) => ({
    id: `c${i}`,
    index: i,
    title: title ?? `第${i}章`,
    importedAt: i,
  });

  const openSelector = async () => {
    fireEvent.click(screen.getByTestId("chapter-select-trigger"));
    // 全量并行负载下 radix Popover+cmdk 挂载可超 waitFor 默认 1000ms
    // (@testing-library/dom asyncUtilTimeout:1000)——显式给足,消「找不到 chapter-select-input」偶发
    await waitFor(
      () => expect(screen.getByTestId("chapter-select-input")).toBeTruthy(),
      { timeout: 10000 },
    );
  };

  afterEach(() => {
    useStudioStore.setState({ activeChapterId: null, chapterSwitchLoading: false });
  });

  it("搜索「灵猫」按标题子串过滤出目标章,无关章不渲染;无匹配时显示空态", async () => {
    render(
      <ScriptTab
        novelChapters={[
          light(1, "第一章 开端"),
          light(2, "第2章:暮色灵猫结替身"),
          light(3, "第三章 尾声"),
        ]}
        {...makeProps()}
      />,
    );
    await openSelector();

    fireEvent.change(screen.getByTestId("chapter-select-input"), {
      target: { value: "灵猫" },
    });
    expect(screen.getByTestId("chapter-option-c2")).toBeTruthy();
    expect(screen.queryByTestId("chapter-option-c1")).toBeNull();
    expect(screen.queryByTestId("chapter-option-c3")).toBeNull();

    // 无匹配:空态占位在座,零 option
    fireEvent.change(screen.getByTestId("chapter-select-input"), {
      target: { value: "不存在的关键词" },
    });
    expect(screen.getByTestId("chapter-select-empty")).toBeTruthy();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("全本规模(4125 章):空搜索 cap=100 只渲染首批;搜「2000」直达第2000章且 exact-index-first 置顶", async () => {
    const many = Array.from({ length: 4125 }, (_, i) => light(i + 1));
    // 干扰章:第1章标题也含「2000」——验证 exact-index(第2000章)优先于标题子串匹配
    many[0] = light(1, "第2000话 特别篇");
    render(<ScriptTab novelChapters={many} {...makeProps()} />);
    await openSelector();

    // cap:4125 章只渲染 100 个 option(未 cap 会全量渲染 4125 项拖垮渲染与 DOM 内存)
    expect(screen.getAllByRole("option").length).toBe(100);
    expect(screen.getByTestId("chapter-select-cap-hint").textContent).toContain(
      "已显示 100 / 共 4125 个匹配",
    );

    fireEvent.change(screen.getByTestId("chapter-select-input"), {
      target: { value: "2000" },
    });
    const options = screen.getAllByRole("option");
    // 序号含「2000」=第2000章;标题含「2000」=第1章干扰项,共 2 项
    expect(options.length).toBe(2);
    expect(options[0].getAttribute("data-testid")).toBe("chapter-option-c2000");
    expect(
      options.some((o) => o.getAttribute("data-testid") === "chapter-option-c1"),
    ).toBe(true);
    expect(screen.queryByTestId("chapter-select-cap-hint")).toBeNull();
  });

  // 全量 vitest 并行负载下,本用例(4125 项渐进渲染 20 轮 + 全量 option 查询)可超
  // vitest 默认 5000ms 用例预算(vitest 4 resolve.testTimeout ??= 5e3;单跑约 3s)——
  // 显式给到 20000ms 量级,消「Test timed out」偶发
  it("1115 渐进加载:滚到近底自动 +200,可一路滑到全量 4125,提示行随全量消失;重开面板重置回首批", async () => {
    const many = Array.from({ length: 4125 }, (_, i) => light(i + 1));
    render(<ScriptTab novelChapters={many} {...makeProps()} />);
    await openSelector();

    const list = screen.getByTestId("chapter-select-list");
    const scrollToList = (top: number, height: number, client: number) => {
      Object.defineProperty(list, "scrollTop", { value: top, configurable: true });
      Object.defineProperty(list, "scrollHeight", { value: height, configurable: true });
      Object.defineProperty(list, "clientHeight", { value: client, configurable: true });
      fireEvent.scroll(list);
    };

    // 首批 100
    expect(screen.getAllByRole("option").length).toBe(100);
    // 滚到近底 → +200 = 300,提示行同步推进
    scrollToList(1060, 1100, 300);
    expect(screen.getAllByRole("option").length).toBe(300);
    expect(screen.getByTestId("chapter-select-cap-hint").textContent).toContain(
      "已显示 300 / 共 4125 个匹配",
    );
    // 远离底部不增发
    scrollToList(0, 3200, 300);
    expect(screen.getAllByRole("option").length).toBe(300);
    // 连续滑到底直到全量(每滚一次+200,顶满 4125 后提示行消失)
    for (let round = 0; round < 20; round += 1) {
      scrollToList(9_999_999, 100, 0);
    }
    expect(screen.getAllByRole("option").length).toBe(4125);
    expect(screen.queryByTestId("chapter-select-cap-hint")).toBeNull();
    // 重开面板重置回首批 100
    fireEvent.click(screen.getByTestId("chapter-select-trigger"));
    await waitFor(
      () => expect(screen.queryByTestId("chapter-select-list")).toBeNull(),
      { timeout: 10000 },
    );
    await openSelector();
    expect(screen.getAllByRole("option").length).toBe(100);
  }, 20000);

  it("键盘路径:ArrowDown 移高亮后 Enter 派发 switchChapter(驱动快路径)", async () => {
    const switchSpy = vi.spyOn(useStudioStore.getState(), "switchChapter");
    render(
      <ScriptTab
        novelChapters={[light(1, "第一章"), light(2, "第二章"), light(3, "第三章")]}
        {...makeProps()}
      />,
    );
    await openSelector();

    fireEvent.keyDown(screen.getByTestId("chapter-select-input"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByTestId("chapter-select-input"), { key: "Enter" });
    // 首项默认高亮,ArrowDown 后=第2项(c2),Enter 派发其 onSelect
    expect(switchSpy).toHaveBeenCalledWith("c2");
  });

  it("cap 提示随输入缩小:搜「24」只剩 13 个匹配,提示行消失", async () => {
    const many = Array.from({ length: 250 }, (_, i) => light(i + 1));
    render(<ScriptTab novelChapters={many} {...makeProps()} />);
    await openSelector();

    expect(screen.getByTestId("chapter-select-cap-hint").textContent).toContain(
      "已显示 100 / 共 250 个匹配",
    );

    fireEvent.change(screen.getByTestId("chapter-select-input"), {
      target: { value: "24" },
    });
    // 1..250 中十进制含「24」:24,124,224,240-249 = 13 个 → ≤cap,提示行消失
    expect(screen.getAllByRole("option").length).toBe(13);
    expect(screen.queryByTestId("chapter-select-cap-hint")).toBeNull();
  });

  it("装载中(chapterSwitchLoading)触发钮禁用+live region 在座;装载完成恢复可用", () => {
    useStudioStore.setState({ activeChapterId: "c1", chapterSwitchLoading: true });
    render(
      <ScriptTab
        novelChapters={[light(1, "第一章"), light(2, "第二章")]}
        {...makeProps()}
      />,
    );

    const trigger = screen.getByTestId("chapter-select-trigger") as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    expect(screen.getByTestId("chapter-switch-loading")).toBeTruthy();

    // 装载完成(store 清位,订阅自动重渲):恢复可用,不恒禁用(setState 须 act 包裹才会刷渲染)
    act(() => {
      useStudioStore.setState({ chapterSwitchLoading: false });
    });
    expect(
      (screen.getByTestId("chapter-select-trigger") as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

// G5(批2 RED,10-13-audit4-gen-chain):组装期占位串防线——livePrompt===null(组装中)时
// 「AI提示词」页「可编辑」禁用+title 自释,防「（正在组装提示词…）」被固化成 userDraft
// (ScriptTab.tsx:207-211 占位串进 promptSource → :392-397 可编辑无守卫直开编辑器);
// 组装完成后恢复可用(守卫只覆盖组装窗口,不得恒禁用)。
describe("组装期占位串防线(G5)", () => {
  const chapter = { id: "ch-g5", index: 1, title: "第一章", sourceText: "正文……", importedAt: 1 };

  it("livePrompt===null(组装中)时「可编辑」禁用+title 自释;组装完成恢复可用", async () => {
    let resolvePreview: ((text: string | null) => void) | undefined;
    const previewMock = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          resolvePreview = resolve;
        }),
    );

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        previewStageUserMessage={previewMock}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));
    const editButton = () => screen.getByRole("button", { name: "可编辑" }) as HTMLButtonElement;

    // 组装中:禁用 + title 自释(现实现无 disabled → 红)
    expect(editButton().disabled).toBe(true);
    expect(editButton().title).toContain("组装");

    // 组装完成:恢复可用(非恒禁用)
    await act(async () => {
      resolvePreview?.("# 完整提示词");
    });
    await waitFor(() => expect(editButton().disabled).toBe(false), { timeout: 10000 });
  });

  // mustFix(10-14 复审):PRD G5 另一半「本地降级版」——livePrompt===""(hook 完整构建失败,
  // previewStageUserMessage 返 null → setLivePrompt(""))时 basePrompt 回退 standardMessages.user
  // (本地 buildStageMessages 降级产物,缺圣经/档案检索/项目记忆/上一集),守卫若只认占位串,
  // 降级版经编辑器固化成 userDraft 实发。
  it("G5:组装失败(livePrompt===\"\"回退本地降级版)时「可编辑」同样禁用", async () => {
    const chapter = { id: "ch-g5-fail", index: 1, title: "第一章", sourceText: "正文……", importedAt: 1 };
    // 完整构建失败:previewStageUserMessage 返 null → ScriptTab setLivePrompt("")
    const previewMock = vi.fn(async () => null);

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        previewStageUserMessage={previewMock}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));

    await waitFor(() => expect(previewMock).toHaveBeenCalled(), { timeout: 10000 });
    const editButton = screen.getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(editButton.disabled).toBe(true);
    expect(editButton.title).toContain("组装");
  });

  // mustFix(10-14 复审)防线二:本地降级版(standardMessages.user)不得固化为 userDraft——
  // 无 hook 回退窗口打开编辑器原样保存 → 一键生成不得把降级版作 userOverride 实发
  it("G5:保存编辑器里的本地降级版(standardMessages.user 原样)不固化成 userDraft 实发", async () => {
    const chapter = { id: "ch-g5-save", index: 1, title: "第一章", sourceText: "正文……", importedAt: 1 };
    const runStageMock = vi.fn();

    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={runStageMock}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );

    // 无 hook 回退窗口:basePrompt=standardMessages.user,「可编辑」可用,直开即降级版
    fireEvent.click(screen.getByRole("button", { name: "AI提示词" }));
    fireEvent.click(screen.getByRole("button", { name: "可编辑" }));
    // 编辑器直存未改的降级版(ScriptEditorDialog 保存钮,portal 内容)
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    // 同阶段切控制页签(userDraft 只按 chapterId/activeStage 清,控制页签切换不清)→ 一键生成
    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    fireEvent.click(
      screen.getByRole("button", { name: "一键生成：按改编模式重新生成(不走修订)" }),
    );

    expect(runStageMock).toHaveBeenCalledTimes(1);
    // 降级版不得作 userOverride 实发:第三参须 undefined(回落 hook 完整组装产物)
    expect(runStageMock).toHaveBeenCalledWith("scriptDraft", chapter, undefined, {
      useReviewFeedback: false,
    });
  });
});

// ── A批(10-14-audit4-residuals)R1/R5/R12 ─────────────────────────────────
// R1:切章装载期间给出「装载中」状态并禁用生成/审核/可编辑(此前只看 scriptStreaming,
//     装载窗口内旧章数据可被生成/编辑)。
// R5:人工改审(审核结果编辑器保存)与 AI 审核同口径——saveAgentWorkData 附
//     reviewTarget=被审剧本条目指纹(id+updatedAt),isReviewFresh 版本比对真源。
// R12/D7:章内最新条目按 updatedAt 口径取(workflow-helpers latestScriptDraftEntry
//     单源),不再按数组序 reverse().find。
describe("切章装载中禁用与章内最新条目口径(A批 R1/R5/R12)", () => {
  const chapter = { id: "ch-a", index: 1, title: "第一章", sourceText: "正文……", sourceId: "src-a", revision: 2, importedAt: 1 };
  const draft = { id: "w-draft", key: "scriptDraft" as const, episodeId: "ch-a", data: "# 当前剧本", createdAt: 10, updatedAt: 100 };
  const review = { id: "w-review", key: "scriptDraftReview" as const, episodeId: "ch-a", data: "# 旧审核", createdAt: 20, updatedAt: 200 };

  type ScriptTabTestProps = ComponentProps<typeof ScriptTab>;
  const makeProps = (overrides: Partial<ScriptTabTestProps> = {}): ScriptTabTestProps => ({
    novelChapters: [chapter],
    agentWorkData: [draft, review],
    saveAgentWorkData: vi.fn(),
    runStage: vi.fn(),
    runReview: vi.fn(),
    manualContext: "",
    directorContext: "",
    styleSummary: "",
    scriptStreaming: null,
    ...overrides,
  });

  const detailPanel = () =>
    document.querySelector("section.script-stage-detail-panel") as HTMLElement;

  afterEach(() => {
    useStudioStore.setState({ activeChapterId: null });
  });

  it("R1 装载中:显示装载中状态,一键生成/审核/可编辑禁用", () => {
    useStudioStore.setState({ activeChapterId: "ch-a", chapterSwitchLoading: true });
    render(<ScriptTab {...makeProps()} />);

    // 装载中状态可见(status live region)
    expect(screen.getByTestId("chapter-switch-loading")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    // 一键生成动作钮(aria-label 唯一)
    const generateBtn = screen.getByRole(
      "button",
      { name: "一键生成：按改编模式重新生成(不走修订)" },
    ) as HTMLButtonElement;
    expect(generateBtn.disabled).toBe(true);
    // 产出「可编辑」(装载前有产出=可用,装载窗口必须禁用)
    const outputEdit = within(detailPanel()).getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(outputEdit.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "审核" }));
    // 审核动作钮与控制页签同名——动作钮在 detail panel 内
    const reviewBtn = within(detailPanel()).getByRole("button", { name: "审核" }) as HTMLButtonElement;
    expect(reviewBtn.disabled).toBe(true);
    const reviewEdit = within(detailPanel()).getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(reviewEdit.disabled).toBe(true);
  });

  it("R1 装载完成(标志位 false):同批按钮恢复可用,不恒禁用", () => {
    useStudioStore.setState({ activeChapterId: "ch-a", chapterSwitchLoading: false });
    render(<ScriptTab {...makeProps()} />);

    expect(screen.queryByTestId("chapter-switch-loading")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    const generateBtn = screen.getByRole(
      "button",
      { name: "一键生成：按改编模式重新生成(不走修订)" },
    ) as HTMLButtonElement;
    expect(generateBtn.disabled).toBe(false);
    const outputEdit = within(detailPanel()).getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(outputEdit.disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "审核" }));
    const reviewBtn = within(detailPanel()).getByRole("button", { name: "审核" }) as HTMLButtonElement;
    expect(reviewBtn.disabled).toBe(false);
    const reviewEdit = within(detailPanel()).getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(reviewEdit.disabled).toBe(false);
  });

  it("R5 人工改审保存:saveAgentWorkData 附 reviewTarget=被审剧本条目 id+updatedAt", () => {
    const saveMock = vi.fn();
    useStudioStore.setState({ activeChapterId: "ch-a" });
    render(<ScriptTab {...makeProps({ saveAgentWorkData: saveMock })} />);

    fireEvent.click(screen.getByRole("button", { name: "审核" }));
    fireEvent.click(within(detailPanel()).getByRole("button", { name: "可编辑" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith(
      "scriptDraftReview",
      "# 旧审核",
      "ch-a",
      expect.objectContaining({
        sourceId: chapter.sourceId,
        revision: chapter.revision,
        reviewTarget: { entryId: "w-draft", updatedAt: 100 },
      }),
    );
  });

  it("R12/D7 产出与审核取章内最新条目按 updatedAt 口径,不按数组序", () => {
    const newerDraft = { id: "w-new", key: "scriptDraft" as const, episodeId: "ch-a", data: "# 新稿正文", createdAt: 2, updatedAt: 200 };
    const olderDraft = { id: "w-old", key: "scriptDraft" as const, episodeId: "ch-a", data: "# 旧稿正文", createdAt: 1, updatedAt: 100 };
    const newerReview = { id: "r-new", key: "scriptDraftReview" as const, episodeId: "ch-a", data: "# 新审核", createdAt: 4, updatedAt: 400 };
    const olderReview = { id: "r-old", key: "scriptDraftReview" as const, episodeId: "ch-a", data: "# 旧审核", createdAt: 3, updatedAt: 300 };
    useStudioStore.setState({ activeChapterId: "ch-a" });
    // 数组序:新条目在前、旧条目在后——reverse().find 会取旧条目(RED 本体)
    render(
      <ScriptTab
        {...makeProps({ agentWorkData: [newerDraft, olderDraft, newerReview, olderReview] })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
    const generateTexts = screen.getAllByTestId("md-preview").map((node) => node.textContent);
    expect(generateTexts).toContain("# 新稿正文");

    fireEvent.click(screen.getByRole("button", { name: "审核" }));
    const reviewTexts = screen.getAllByTestId("md-preview").map((node) => node.textContent);
    expect(reviewTexts).toContain("# 新审核");
  });
});

// R10/D22(design §1.5):剧本页回落展示剧本文件——本章无 App 内剧本草稿时,只读展示
// 漫剧剧本库文件(novel/drama/<章>_漫剧.md)+来源标注;有草稿时不读库;读库失败回落空态。
// 「可编辑」恒只看 output(design §1.5 不动清单),回落文本不可编辑。
describe("剧本库回落展示(R10)", () => {
  const chapter = { id: "ch-lib-1", index: 1, title: "第一章", sourceText: "正文……", importedAt: 1 };
  const initialProjectId = useProjectStore.getState().activeProjectId;
  const readTextMock = vi.fn();

  const installBridge = () => {
    (window as unknown as Record<string, unknown>).projectFiles = { readText: readTextMock };
    useProjectStore.setState({ activeProjectId: "proj-lib" });
  };

  beforeEach(() => {
    readTextMock.mockReset();
  });

  const openGeneratePanel = () => {
    fireEvent.click(screen.getByRole("button", { name: "一键生成" }));
  };

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).projectFiles;
    useProjectStore.setState({ activeProjectId: initialProjectId });
  });

  it("无 scriptDraft 且剧本文件可读:展示剧本文件正文+「剧本库 · 只读」标注,「可编辑」禁用", async () => {
    readTextMock.mockResolvedValue({ success: true, text: "# 剧本库正文\n\n△开场动作。" });
    installBridge();
    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );
    openGeneratePanel();

    // 正文回落为剧本库文件内容
    await waitFor(() => {
      expect(screen.getByTestId("md-preview").textContent).toContain("△开场动作。");
    });
    // 来源标注:「剧本库 · novel/drama/<章>_漫剧.md · 只读」
    expect(
      screen.getByText("剧本库 · novel/drama/ch-lib-1_漫剧.md · 只读"),
    ).toBeTruthy();
    // 「可编辑」恒只看 output:无草稿回落态下保持禁用
    const editButton = screen.getByRole("button", { name: "可编辑" }) as HTMLButtonElement;
    expect(editButton.disabled).toBe(true);
  });

  it("有 scriptDraft:不为剧本文件调用读桥,输出仍是草稿", () => {
    readTextMock.mockResolvedValue({ success: true, text: "# 剧本库正文\n\n不应被读到" });
    installBridge();
    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[
          { id: "w-lib", key: "scriptDraft" as const, episodeId: "ch-lib-1", data: "# 已有草稿正文", createdAt: 1, updatedAt: 1 },
        ]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );
    openGeneratePanel();

    expect(readTextMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("md-preview").textContent).toContain("# 已有草稿正文");
    expect(screen.queryByText(/剧本库 ·/)).toBeNull();
  });

  it("读取失败:仍显示「暂无生成内容。」,不出现剧本库标注", async () => {
    readTextMock.mockResolvedValue({ success: false, error: "ENOENT" });
    installBridge();
    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[]}
        saveAgentWorkData={vi.fn()}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );
    openGeneratePanel();

    await waitFor(() => expect(readTextMock).toHaveBeenCalled());
    expect(screen.getByTestId("md-preview").textContent).toContain("暂无生成内容。");
    expect(screen.queryByText(/剧本库 ·/)).toBeNull();
  });
});

// 任务 10-27-daojie-narrative-fidelity L2 片七:剧本稿保真裁定区。本章最新稿带着保真元信息、且有待裁的
// 重要删改时,审核页逐项列出原文摘录、理由、有无承载;每项的接受与拒绝各调一次裁定动作,带当时的门指纹与
// 条目编号;动作拒绝时(稿在点击前变过)把拒绝理由显示出来、什么都不写;审核文本框里写「通过」再保存,只落
// 普通的剧本审核条目,不产生裁定。裁定区自己经 useStudioStore 取状态与动作,不经 ScriptTab 的属性传。
describe("剧本稿保真裁定区(任务 10-27 L2)", () => {
  // 盖戳时项目号由项目库现取,没有活动项目记空串(与 studio-store 注入读取器的口径一致)
  const projectId = useProjectStore.getState().activeProjectId ?? "";
  const sourceText = "甲在谷口站着。\n乙把剑递给他。";
  const draftText = "# 当前剧本\n甲站在谷口。\n乙递剑。";
  const OMITTED = "source:1:0:3:omitted";
  const DEFERRED = "source:1:3:7:deferred";
  const chapter = { id: "ch-fid", index: 1, title: "第一章", sourceText, sourceId: "src-fid", revision: 1, importedAt: 1 };
  // 盖了戳、审过、带着两条待裁重要删改的稿:第二行原文里一条重要主张被整段遗漏(无承载),
  // 另一条重要主张被后置(有承载)
  const draft: AgentWorkData = {
    id: "w-fid",
    key: "scriptDraft",
    episodeId: "ch-fid",
    data: draftText,
    createdAt: 10,
    updatedAt: 100,
    narrativeFidelity: {
      contractVersion: "narrative-fidelity-v1",
      projectId,
      episodeId: "ch-fid",
      sourceFingerprint: narrativeSourceFingerprint(projectId, "ch-fid", sourceText),
      draftFingerprint: narrativeDraftFingerprint(draftText),
      reviewTarget: { entryId: "w-fid", updatedAt: 100 },
      auditProtocol: "bidirectional-v1",
      audit: {
        protocolVersion: "bidirectional-v1",
        technicallyValid: true,
        sourceDispositions: [
          { sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: 7, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [1], reason: "开场保留" }] },
          { sourceQuoteIndex: 1, claims: [
            { sourceStart: 0, sourceEnd: 3, category: "fact", importance: "important", disposition: "omitted", medium: "none", knowledgeAttributionChanged: false, outputQuoteIndexes: [], reason: "递剑的人被略去" },
            { sourceStart: 3, sourceEnd: 7, category: "motivation", importance: "important", disposition: "deferred", medium: "dialogue", knowledgeAttributionChanged: false, outputQuoteIndexes: [2], reason: "递剑的缘由后置到台词" },
          ] },
        ],
        decisionItems: [
          { itemId: OMITTED, sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 3, disposition: "omitted" },
          { itemId: DEFERRED, sourceQuoteIndex: 1, sourceStart: 3, sourceEnd: 7, disposition: "deferred" },
        ],
      },
      decisions: [],
      decisionRevision: 0,
    },
  };
  const review = { id: "w-fid-review", key: "scriptDraftReview" as const, episodeId: "ch-fid", data: "# 旧审核", createdAt: 20, updatedAt: 200 };
  const context = { projectId, episodeId: "ch-fid", sourceText };
  const gateFingerprint = () => evaluateNarrativeReadiness(context, draft).gateFingerprint;

  const initial = {
    activeChapterId: useStudioStore.getState().activeChapterId,
    novelChapters: useStudioStore.getState().novelChapters,
    agentWorkData: useStudioStore.getState().agentWorkData,
    decideNarrativeChange: useStudioStore.getState().decideNarrativeChange,
    chapterSwitchLoading: useStudioStore.getState().chapterSwitchLoading,
  };
  afterEach(() => {
    useStudioStore.setState(initial);
  });

  const openReview = (
    scriptDraft: AgentWorkData = draft,
    saveAgentWorkData: ComponentProps<typeof ScriptTab>["saveAgentWorkData"] = vi.fn(() => "review-id"),
  ) => {
    useStudioStore.setState({ activeChapterId: "ch-fid", novelChapters: [chapter], agentWorkData: [scriptDraft, review] });
    render(
      <ScriptTab
        novelChapters={[chapter]}
        agentWorkData={[scriptDraft, review]}
        saveAgentWorkData={saveAgentWorkData}
        runStage={vi.fn()}
        runReview={vi.fn()}
        manualContext=""
        directorContext=""
        styleSummary=""
        scriptStreaming={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "审核" }));
  };
  const detailPanel = () => document.querySelector("section.script-stage-detail-panel") as HTMLElement;
  const itemRows = () => within(screen.getByTestId("narrative-fidelity-review")).getAllByTestId("narrative-fidelity-item");

  it("逐项显示原文摘录、理由与有无承载;不自动选中,也没有批量接受", () => {
    openReview();
    const panel = screen.getByTestId("narrative-fidelity-review");
    const rows = within(panel).getAllByTestId("narrative-fidelity-item");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("乙把剑");
    expect(rows[0]!.textContent).toContain("递剑的人被略去");
    expect(rows[0]!.textContent).toContain("无承载");
    expect(rows[1]!.textContent).toContain("递给他。");
    expect(rows[1]!.textContent).toContain("递剑的缘由后置到台词");
    expect(rows[1]!.textContent).toContain("乙递剑。");
    expect(rows[1]!.textContent).not.toContain("无承载");
    expect(panel.textContent).not.toContain("已接受");
    expect(panel.textContent).not.toContain("已拒绝");
    expect(within(panel).queryByRole("button", { name: /全部/ })).toBeNull();
  });

  it("每个重要项的接受与拒绝各调用一次裁定动作,带当时的门指纹与条目编号", () => {
    const decide = vi.fn(() => ({ ok: true as const, gateFingerprint: "next" }));
    useStudioStore.setState({ decideNarrativeChange: decide });
    openReview();
    const rows = itemRows();
    fireEvent.click(within(rows[0]!).getByRole("button", { name: /^接受/ }));
    fireEvent.click(within(rows[1]!).getByRole("button", { name: /^拒绝/ }));
    expect(decide.mock.calls).toEqual([
      ["w-fid", gateFingerprint(), OMITTED, "accepted"],
      ["w-fid", gateFingerprint(), DEFERRED, "rejected"],
    ]);
  });

  it("稿在点击前变过(指纹不符)时不生效:显示拒绝理由,什么都不写", () => {
    const reason = "这条稿的保真状态已经变了(原文、稿件或裁定更新过),请刷新后再操作";
    const decide = vi.fn(() => ({ ok: false as const, reason }));
    useStudioStore.setState({ decideNarrativeChange: decide });
    openReview();
    const row = itemRows()[0]!;
    fireEvent.click(within(row).getByRole("button", { name: /^接受/ }));
    expect(decide).toHaveBeenCalledTimes(1);
    const panel = screen.getByTestId("narrative-fidelity-review");
    expect(within(panel).getByRole("alert").textContent).toContain(reason);
    expect(row.textContent).not.toContain("已接受");
    expect(useStudioStore.getState().agentWorkData[0]!.narrativeFidelity?.decisions).toEqual([]);
  });

  it("拒绝理由按条目记:别处动了稿之后理由还在(这次点击没成);那条裁成了或稿换了才消", () => {
    openReview();
    const originalDecide = useStudioStore.getState().decideNarrativeChange;
    // 第一次点击:动作之前稿已经变过(门指纹不符)→ 真实动作拒绝
    const first = vi.fn((entryId: string, gate: string, itemId: string, decision: "accepted" | "rejected") => {
      useStudioStore.setState({
        agentWorkData: useStudioStore.getState().agentWorkData.map((item) =>
          item.id === "w-fid"
            ? { ...item, narrativeFidelity: { ...item.narrativeFidelity!, decisionRevision: 1 } }
            : item,
        ),
      });
      return originalDecide(entryId, gate, itemId, decision);
    });
    // 替换动作要装在 act 里让组件先重渲:否则按钮的点击闭包还握着旧动作,绕过了这次模拟
    act(() => {
      useStudioStore.setState({ decideNarrativeChange: first as unknown as typeof originalDecide });
    });
    fireEvent.click(within(itemRows()[0]!).getByRole("button", { name: /^接受/ }));
    expect(first).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().agentWorkData[0]!.narrativeFidelity?.decisions).toEqual([]);
    expect(within(screen.getByTestId("narrative-fidelity-review")).getByRole("alert").textContent).toContain("保真状态已经变了");
    // 状态再变(又一处动过稿):理由仍显示——这次点击确实被拒了,要让人看得见
    useStudioStore.setState({
      agentWorkData: useStudioStore.getState().agentWorkData.map((item) =>
        item.id === "w-fid"
          ? { ...item, narrativeFidelity: { ...item.narrativeFidelity!, decisionRevision: 2 } }
          : item,
      ),
    });
    expect(within(screen.getByTestId("narrative-fidelity-review")).getByRole("alert").textContent).toContain("保真状态已经变了");
  });

  it("点击与重渲之间的竞态(store 已变、组件还没重渲):真实动作拒绝后,新门指纹下仍把拒绝理由显示出来", () => {
    // 真实动作:点击那一刻界面上是旧门指纹;动作执行前 store 里的稿变了一下
    openReview();
    const [liveId] = ["w-fid"];
    // 界面上按钮点击时调用 store 的真实 decider;这里在它之前改 store,重现评审指出的竞态
    const originalDecide = useStudioStore.getState().decideNarrativeChange;
    const raceDecide = vi.fn((entryId: string, gate: string, itemId: string, decision: "accepted" | "rejected") => {
      // 点击与动作执行之间 store 变了(组件在这一拍还没重渲,带着点击时的旧门指纹)
      useStudioStore.setState({
        agentWorkData: useStudioStore.getState().agentWorkData.map((item) =>
          item.id === liveId
            ? { ...item, narrativeFidelity: { ...item.narrativeFidelity!, decisionRevision: 1 } }
            : item,
        ),
      });
      return originalDecide(entryId, gate, itemId, decision);
    });
    act(() => {
      useStudioStore.setState({ decideNarrativeChange: raceDecide as unknown as typeof originalDecide });
    });
    expect(useStudioStore.getState().decideNarrativeChange).toBe(raceDecide);
    fireEvent.click(within(itemRows()[0]!).getByRole("button", { name: /^接受/ }));
    expect(raceDecide).toHaveBeenCalledTimes(1);
    // 此刻组件已按新 store 重渲:新门指纹与点击时不同,但拒绝理由仍须可见
    expect(useStudioStore.getState().agentWorkData[0]!.narrativeFidelity?.decisions).toEqual([]);
    expect(within(screen.getByTestId("narrative-fidelity-review")).getByRole("alert").textContent).toContain("保真状态已经变了");
  });

  it("拒绝理由只在那一项还待裁、还是那条稿时显示:那条在别处裁成了,或稿换了,就不显示", () => {
    const reason = "这条稿的保真状态已经变了(原文、稿件或裁定更新过),请刷新后再操作";
    useStudioStore.setState({ decideNarrativeChange: vi.fn(() => ({ ok: false as const, reason })) });
    openReview();
    fireEvent.click(within(itemRows()[0]!).getByRole("button", { name: /^接受/ }));
    expect(screen.getByRole("alert").textContent).toContain(reason);
    // 那一条在别处裁成了(不再待裁):旧理由不再是这次的
    act(() => {
      useStudioStore.setState({
        agentWorkData: useStudioStore.getState().agentWorkData.map((item) =>
          item.id === "w-fid"
            ? { ...item, narrativeFidelity: { ...item.narrativeFidelity!, decisions: [{ itemId: OMITTED, decision: "accepted" as const, decidedAt: 1 }], decisionRevision: 1 } }
            : item,
        ),
      });
    });
    expect(screen.queryByRole("alert")).toBeNull();
    // 另一条被拒,理由回来;随后稿换成更新的另一条:理由不显示
    fireEvent.click(within(itemRows()[1]!).getByRole("button", { name: /^拒绝/ }));
    expect(screen.getByRole("alert").textContent).toContain(reason);
    const nextDraft = { ...draft, id: "w-fid-2", updatedAt: 101, narrativeFidelity: { ...draft.narrativeFidelity!, reviewTarget: { entryId: "w-fid-2", updatedAt: 101 } } };
    act(() => {
      useStudioStore.setState({ agentWorkData: [nextDraft, useStudioStore.getState().agentWorkData[1]!] });
    });
    expect(screen.getByTestId("narrative-fidelity-review")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("切章装载期间接受与拒绝都禁用,点了也不调裁定动作", () => {
    const decide = vi.fn(() => ({ ok: true as const, gateFingerprint: "next" }));
    useStudioStore.setState({ decideNarrativeChange: decide, chapterSwitchLoading: true });
    openReview();
    const row = itemRows()[0]!;
    const accept = within(row).getByRole("button", { name: /^接受/ });
    const reject = within(row).getByRole("button", { name: /^拒绝/ });
    expect((accept as HTMLButtonElement).disabled).toBe(true);
    expect((reject as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(accept);
    expect(decide).not.toHaveBeenCalled();
  });

  it("用真实裁定动作:两项都接受后裁定落在那条稿上,稿件更新时间不动,裁定区转为就绪", () => {
    openReview();
    fireEvent.click(within(itemRows()[0]!).getByRole("button", { name: /^接受/ }));
    fireEvent.click(within(itemRows()[1]!).getByRole("button", { name: /^接受/ }));
    const stored = useStudioStore.getState().agentWorkData.find((item) => item.id === "w-fid");
    expect(stored?.narrativeFidelity?.decisions.map((item) => [item.itemId, item.decision])).toEqual([
      [OMITTED, "accepted"],
      [DEFERRED, "accepted"],
    ]);
    expect(stored?.updatedAt).toBe(100);
    expect(evaluateNarrativeReadiness(context, stored).state).toBe("ready");
    expect(screen.getByTestId("narrative-fidelity-review").textContent).toContain("保真就绪");
  });

  it("审核文本框里输入「通过」再保存:只落普通的剧本审核条目,不产生裁定", () => {
    const saveMock = vi.fn();
    const decide = vi.fn();
    useStudioStore.setState({ decideNarrativeChange: decide });
    openReview(draft, saveMock);

    fireEvent.click(within(detailPanel()).getByRole("button", { name: "可编辑" }));
    fireEvent.change(screen.getByTestId("md-editor-input"), { target: { value: "通过" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith(
      "scriptDraftReview",
      "通过",
      "ch-fid",
      expect.objectContaining({ reviewTarget: { entryId: "w-fid", updatedAt: 100 } }),
    );
    expect(decide).not.toHaveBeenCalled();
    expect(useStudioStore.getState().agentWorkData[0]!.narrativeFidelity?.decisions).toEqual([]);
  });

  it("没有保真元信息的历史稿:不出现裁定区", () => {
    const legacy: AgentWorkData = { ...draft, narrativeFidelity: undefined };
    openReview(legacy);
    expect(screen.queryByTestId("narrative-fidelity-review")).toBeNull();
  });

  it("重要删改一条都没有的稿(已就绪、无可裁):不占位", () => {
    const audited = draft.narrativeFidelity!.audit!;
    const clean: AgentWorkData = {
      ...draft,
      narrativeFidelity: {
        ...draft.narrativeFidelity!,
        audit: {
          protocolVersion: "bidirectional-v1",
          technicallyValid: true,
          // 去向表要覆盖原文每一行:两行都留,只是第二行里没有重要删改
          sourceDispositions: [
            audited.sourceDispositions[0],
            { sourceQuoteIndex: 1, claims: [{ sourceStart: 0, sourceEnd: 7, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [2], reason: "递剑保留" }] },
          ],
          decisionItems: [],
        },
      },
    };
    expect(evaluateNarrativeReadiness(context, clean)).toMatchObject({ state: "ready", items: [] });
    openReview(clean);
    expect(screen.queryByTestId("narrative-fidelity-review")).toBeNull();
  });
});
