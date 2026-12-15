import { describe, expect, it } from "vitest";
import type { StudioWorkflowSaveCause } from "@/types/studio-workflow-window";
import { describeStudioWorkflowSaveFailure } from "./studio-workflow-save-recovery";

const EXPECTED: Record<StudioWorkflowSaveCause, { message: string; retry: "safe" | "confirm" | "none" }> = {
  "predecessor-not-published": { message: "前一笔保存没有成功，本项目的保存已暂停。", retry: "safe" },
  "layout-migrated": { message: "项目目录刚被应用搬进 store/，这条保存没跟上。", retry: "safe" },
  "source-changed": { message: "盘上这个项目的工作流文件被别处改过。", retry: "confirm" },
  "generation-changed": { message: "这一章的生成目标已变化，请重新进入该章的生成。", retry: "none" },
  "unknown-image": {
    message: "无法判断盘面状态，本项目已锁定；请先记下要保留的内容，再重启应用（重启会丢编辑）。",
    retry: "none",
  },
  "gate-rejected": {
    message: "项目当前被锁，保存不能继续；请先记下要保留的内容，再重启应用（重启会丢编辑）。",
    retry: "none",
  },
  "session-changed": { message: "窗口已切换或重新装载；这些编辑尚未落盘，重启或重新打开项目会丢失它们，请先记下要保留的内容。", retry: "none" },
  "not-published": { message: "本次保存被拒或没写成，盘面未改动。", retry: "safe" },
};

describe("describeStudioWorkflowSaveFailure", () => {
  for (const cause of Object.keys(EXPECTED) as StudioWorkflowSaveCause[]) {
    it(`maps ${cause} to its own message and retry policy`, () => {
      expect(describeStudioWorkflowSaveFailure(cause)).toEqual(EXPECTED[cause]);
    });
  }

  it("spells out that a fatal failure loses edits on restart", () => {
    expect(describeStudioWorkflowSaveFailure("unknown-image").message).toContain("重启会丢编辑");
  });
});
