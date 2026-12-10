// 扩写留痕三件:①退回原文出片(1209;1210 用户令「扩写出现空稿时,立即暂停执行」之后只剩「与分段计划对不上」这一种,
// 空稿不再退回)——每镜落一条带镜序的日志;提示则单镜当场给、批量攒到批末给一次。「该镜落账之后才留痕」的时机由
// 调用方保证,见 use-storyboard-h3-video-batch.test.tsx 的「分段线扩写」一组。②缺权重按关态出片留痕(发车前查到
// 引擎上没有扩写器权重):发生在发车之前,不用等落账;提示与日志口径相同。③空稿暂停(1210):发车链拿到空稿、这一镜
// 停住时落一条带镜序、镜号与章号的日志并给出要抛的错;提示由发车链的调用方当场给(批量的与单镜的两句话在这里钉住)。
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  PeEmptyDraftPausedError,
  PE_NOTICE_TOAST_DURATION_MS,
  peFallbackToastMessage,
  pePausedBatchToastMessage,
  pePausedSingleToastMessage,
  PE_EMPTY_DRAFT_PAUSED,
  peWeightMissingToastMessage,
} from "./h3-prompt-extender";
import { flushPromptFallbacks, notePeWeightMissing, notePromptFallback, pauseForEmptyDraft } from "./h3-prompt-fallback-note";

const toast = vi.hoisted(() => ({ warning: vi.fn(), error: vi.fn() }));
const logEventMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/diagnostics/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/diagnostics/logger")>();
  return { ...actual, logEvent: logEventMock }; // createOperationId 用真身(操作号格式由它定)
});

type LogEntry = { level: string; category: string; operationId: string; message: string; context: unknown };
const logEntries = () => logEventMock.mock.calls.map(([entry]) => entry as LogEntry);
const SHOT = { index: 15, id: "sb-chapter-001-015", episodeId: "chapter-001" };

describe("退回原文留痕(1209;1210 起只剩「与分段计划对不上」)", () => {
  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例批量攒下的镜序(模块级清单)
    toast.warning.mockClear();
    logEventMock.mockClear();
  });

  it("单镜(notePromptFallback 镜序,不在批量中):当场提示一次并列镜序,同时落一条 warn 日志", () => {
    notePromptFallback(2);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    // 这句三十来个字,比缺省的 4 秒多停一会儿
    expect(toast.warning).toHaveBeenCalledWith("扩写稿与分段计划对不上,已自动改用原提示词出片:S02", { duration: PE_NOTICE_TOAST_DURATION_MS });
    expect(logEntries()).toHaveLength(1);
    expect(logEntries()[0]).toMatchObject({
      level: "warn",
      category: "workflow",
      message: "H3 提示词扩写稿与分段计划对不上,已自动改用原提示词出片",
      context: { shotIndex: 2 },
    });
    expect(logEntries()[0]!.operationId).toMatch(/^h3-prompt-fallback-[A-Za-z0-9-]+$/); // 操作号 = 前缀 + createOperationId 的随机段
  });

  it("批量进行中:每镜照常落日志,提示先攒着;批末 flush 一次提示、按镜序列出;再 flush 不重复提示", () => {
    notePromptFallback(2, true);
    notePromptFallback(5, true);
    notePromptFallback(7, true);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(logEntries().map((entry) => entry.context)).toEqual([{ shotIndex: 2 }, { shotIndex: 5 }, { shotIndex: 7 }]);
    flushPromptFallbacks();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith("扩写稿与分段计划对不上,已自动改用原提示词出片:S02 S05 S07", { duration: PE_NOTICE_TOAST_DURATION_MS });
    flushPromptFallbacks();
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it("没有回退的镜时 flush 不提示", () => {
    flushPromptFallbacks();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});

describe("缺权重按关态出片留痕(1209:发车前查到引擎上没有扩写器权重)", () => {
  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例攒下的镜序(模块级清单)
    toast.warning.mockClear();
    logEventMock.mockClear();
  });
  const weightLogs = () => logEntries().filter((entry) => entry.operationId.startsWith("h3-prompt-extender-weight-missing"));

  it("单镜:当场提示(带权重件名与镜序),同时落一条带镜序与权重的 warn 日志", () => {
    notePeWeightMissing(2, false, "gemma4_12b_h3_pe_fp8_scaled.safetensors");
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith("引擎里没有扩写器权重 gemma4_12b_h3_pe_fp8_scaled.safetensors,已按扩写关出片:S02", { duration: PE_NOTICE_TOAST_DURATION_MS });
    expect(weightLogs()).toHaveLength(1);
    expect(weightLogs()[0]).toMatchObject({
      level: "warn",
      category: "workflow",
      message: "H3 提示词扩写器权重不在引擎上,已按扩写关出片",
      context: { shotIndex: 2, weight: "gemma4_12b_h3_pe_fp8_scaled.safetensors" },
    });
  });

  it("批量进行中:提示先攒着;批末与退回原文各提示一次、互不混;再 flush 不重复", () => {
    notePeWeightMissing(2, true, "gemma4_12b_h3_pe_fp8_scaled.safetensors");
    notePeWeightMissing(5, true, "gemma4_12b_h3_pe_fp8_scaled.safetensors");
    notePromptFallback(9, true);
    expect(toast.warning).not.toHaveBeenCalled();
    flushPromptFallbacks();
    expect(toast.warning.mock.calls.map(([message]) => message)).toEqual([
      "扩写稿与分段计划对不上,已自动改用原提示词出片:S09",
      "引擎里没有扩写器权重 gemma4_12b_h3_pe_fp8_scaled.safetensors,已按扩写关出片:S02 S05",
    ]);
    flushPromptFallbacks();
    expect(toast.warning).toHaveBeenCalledTimes(2);
    // 批末那两句同样多停一会儿(批量攒下的镜序一多,句子更长)
    expect(toast.warning).toHaveBeenCalledWith("扩写稿与分段计划对不上,已自动改用原提示词出片:S09", { duration: PE_NOTICE_TOAST_DURATION_MS });
    expect(toast.warning).toHaveBeenCalledWith("引擎里没有扩写器权重 gemma4_12b_h3_pe_fp8_scaled.safetensors,已按扩写关出片:S02 S05", { duration: PE_NOTICE_TOAST_DURATION_MS });
  });
});

describe("空稿暂停(1210 用户令「扩写出现空稿时,立即暂停执行」)", () => {
  const pausedLogs = () => logEntries().filter((entry) => entry.operationId.startsWith("h3-prompt-paused"));

  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例攒下的镜序(模块级清单)
    toast.warning.mockClear();
    toast.error.mockClear();
    logEventMock.mockClear();
  });

  it("落一条带镜序、镜号、章号与「是否在批量中」的 warn 日志,返回的错就是发车链要抛的那一种", () => {
    const error = pauseForEmptyDraft(SHOT, true);
    expect(error).toBeInstanceOf(PeEmptyDraftPausedError);
    expect(error.message).toBe(PE_EMPTY_DRAFT_PAUSED);
    expect(pausedLogs()).toHaveLength(1);
    expect(pausedLogs()[0]).toMatchObject({
      level: "warn",
      category: "workflow",
      message: "H3 提示词扩写稿是空的,已暂停出片",
      context: { shotIndex: 15, shotId: "sb-chapter-001-015", episodeId: "chapter-001", batchRunning: true },
    });
    expect(pausedLogs()[0]!.operationId).toMatch(/^h3-prompt-paused-[A-Za-z0-9-]+$/);
  });

  it("不在这里提示,也不进批末的清单:批量当场停、单镜重生成由按钮报错,话由发车链的调用方给", () => {
    pauseForEmptyDraft(SHOT, true);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    flushPromptFallbacks();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("日志说的是「已暂停」——与退回原文那条日志(已自动改用原提示词出片)不是一句,事后查得出这一镜是停了还是出了", () => {
    pauseForEmptyDraft(SHOT, false);
    notePromptFallback(16, false);
    expect(logEntries().map((entry) => entry.message)).toEqual([
      "H3 提示词扩写稿是空的,已暂停出片",
      "H3 提示词扩写稿与分段计划对不上,已自动改用原提示词出片",
    ]);
  });

  it("批量的提示:停在哪一镜、为什么停、停之前出了几镜、怎么接着出、这一镜怎么办;单镜的提示:这一镜没出片、怎么办", () => {
    expect(pePausedBatchToastMessage(15)).toBe(
      "S15 扩写稿是空的,批量已停在这一镜(这一镜没有出片);再点一次出片会跳过这一镜、从后面的镜头接着出;这一镜可在关掉「出视频前扩写提示词」后单独重生成",
    );
    expect(pePausedBatchToastMessage(2, 1)).toBe(
      "S02 扩写稿是空的,批量已停在这一镜(这一镜没有出片),已出片 1 镜待审;再点一次出片会跳过这一镜、从后面的镜头接着出;这一镜可在关掉「出视频前扩写提示词」后单独重生成",
    );
    expect(pePausedSingleToastMessage(15)).toBe("S15 扩写稿是空的,这一镜没有出片;可在关掉「出视频前扩写提示词」后重试");
  });

  it("几句都够长,停留时间按字数留够:按每秒 5 个字读也读得完(应用里提示缺省只停 4 秒,读不完就没了)", () => {
    const weight = "gemma4_12b_h3_pe_fp8_scaled.safetensors";
    const longest = Math.max(
      pePausedBatchToastMessage(15, 12).length,
      pePausedSingleToastMessage(15).length,
      peFallbackToastMessage([2, 5, 7]).length,
      peWeightMissingToastMessage([2, 5, 7, 9, 11], weight).length,
    );
    expect(longest).toBeGreaterThan(40); // 缺省那 4 秒读不完的长度
    expect(PE_NOTICE_TOAST_DURATION_MS).toBeGreaterThanOrEqual(Math.ceil(longest / 5) * 1000);
  });
});
