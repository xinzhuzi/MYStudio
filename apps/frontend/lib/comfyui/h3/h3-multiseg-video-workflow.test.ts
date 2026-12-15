// 1215 分段线图内扩写:App 组装必须摘掉图内扩写段(不双扩写)。
// 图内段由 build/scripts/h3_pe_segment_build_multiseg.py 生成;App 的扩写仍走
// h3-multiseg-prompt-extender.ts 的发车链,组装出的执行图里不得再出现扩写节点。
import { describe, expect, it } from "vitest";

import { buildShotH3MultisegApiWorkflow } from "./h3-multiseg-video-workflow";
import type { WorkflowNode } from "./h3-workflow-shared";
import type { StoryboardItem } from "@/types/studio";

const makeShot = () => ({
  id: "sb-chapter-001-001", episodeId: "chapter-001", index: 1, trackKey: "main", trackId: "track-1",
  duration: 20, durationTarget: 20, prompt: "备用画面描述", videoDesc: "雨夜中的石桥",
  assetIds: [], lines: "", sound: "远处的雨声",
  mediaRef: { kind: "image" as const, path: "project-file://frame.jpg" },
  shotSemantics: { sceneViewpointId: "bridge", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨幕落下", actionOut: "水面泛起涟漪" },
}) as unknown as StoryboardItem;

const IN_GRAPH_IDS = new Set([6100, 6101, 6102, 6103, 6104, 6105, 6106, 6107, 6108, 6109, 6110]);

function uiNode(ui: Record<string, unknown>, id: number): WorkflowNode {
  const node = (ui.nodes as WorkflowNode[]).find((item) => item.id === id);
  if (!node) throw new Error(`界面图缺节点 ${id}`);
  return node;
}

describe("分段线组装摘除图内扩写段(1215)", () => {
  const input = { shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "ambient" as const };
  const result = () => buildShotH3MultisegApiWorkflow(input);

  it("执行图不含 TextGenerateV2 / MyH3Multiseg* / 6100 段节点", () => {
    const { apiGraph } = result();
    for (const [id, node] of Object.entries(apiGraph)) {
      expect(IN_GRAPH_IDS.has(Number(id)), `图内扩写节点 ${id} 仍在执行图`).toBe(false);
      expect(node.class_type.startsWith("MyH3Multiseg"), id).toBe(false);
      expect(node.class_type, id).not.toBe("TextGenerateV2");
    }
  });

  it("100.long_prompt 直填分段提示词、3031.prompt 直连 3030", () => {
    const { apiGraph, multisegPrompt } = result();
    expect(apiGraph["100"]!.inputs.long_prompt).toBe(multisegPrompt.longPrompt);
    expect(apiGraph["3030"]!.inputs.value).toBe(multisegPrompt.longPrompt);
    expect(apiGraph["3031"]!.inputs.prompt).toEqual(["3030", 0]);
  });

  it("界面图同样摘掉扩写段:100 没有提升的 long_prompt 输入,3031.prompt 重新直连 3030", () => {
    const { uiWorkflow } = result();
    const ui = uiWorkflow as Record<string, unknown>;
    expect((ui.nodes as WorkflowNode[]).some((node) => IN_GRAPH_IDS.has(node.id))).toBe(false);
    // 图内段的组框一并摘掉,界面图里不留空组
    expect((ui.groups as Array<{ title?: string }>).some((group) => group.title?.includes("提示词扩写"))).toBe(false);
    const parameter = uiNode(ui, 100);
    expect((parameter.inputs ?? []).some((entry) => entry.name === "long_prompt")).toBe(false);
    const condition = uiNode(ui, 3031);
    const prompt = (condition.inputs ?? []).find((entry) => entry.name === "prompt");
    expect(prompt?.link).toBeTypeOf("number");
    const links = ui.links as Array<[number, number, number, number, number, string]>;
    const row = links.find((link) => link[0] === prompt?.link);
    expect(row?.[1]).toBe(3030);
    // 三处挂接一致:3030 输出口登记、3031 输入口 link、links 表
    const source = uiNode(ui, 3030);
    expect((source.outputs?.[0]?.links as number[])).toContain(prompt?.link);
  });
});
