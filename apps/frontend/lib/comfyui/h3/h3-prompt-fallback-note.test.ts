// 空稿回退留痕(1209):扩写器偶发写崩成空稿(引擎照报成功),三采工作流自动改用原提示词出片——每镜落一条带镜序的
// 日志;提示则单镜当场给、批量攒到批末给一次。「该镜落账之后才留痕」的时机由调用方保证,
// 见 use-storyboard-h3-video-batch.test.tsx 的「空稿回退留痕」一组。
import { beforeEach, describe, expect, it, vi } from "vitest";

import { flushPromptFallbacks, notePromptFallback } from "./h3-prompt-fallback-note";

const toast = vi.hoisted(() => ({ warning: vi.fn() }));
const logEventMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/diagnostics/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/diagnostics/logger")>();
  return { ...actual, logEvent: logEventMock }; // createOperationId 用真身(操作号格式由它定)
});

type LogEntry = { level: string; category: string; operationId: string; message: string; context: unknown };
const logEntries = () => logEventMock.mock.calls.map(([entry]) => entry as LogEntry);

describe("空稿回退留痕(1209)", () => {
  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例批量攒下的镜序(模块级清单)
    toast.warning.mockClear();
    logEventMock.mockClear();
  });

  it("单镜(notePromptFallback 镜序,不在批量中):当场提示一次并列镜序,同时落一条 warn 日志", () => {
    notePromptFallback(2);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith("扩写稿是空的,已自动改用原提示词出片:S02");
    expect(logEntries()).toHaveLength(1);
    expect(logEntries()[0]).toMatchObject({
      level: "warn",
      category: "workflow",
      message: "H3 提示词扩写稿为空,已自动改用原提示词出片",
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
    expect(toast.warning).toHaveBeenCalledWith("扩写稿是空的,已自动改用原提示词出片:S02 S05 S07");
    flushPromptFallbacks();
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it("没有回退的镜时 flush 不提示", () => {
    flushPromptFallbacks();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
