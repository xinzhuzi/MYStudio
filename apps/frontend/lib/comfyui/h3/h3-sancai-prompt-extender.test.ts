// 三采线提示词扩写先行(1210):只扩写的图与装回稿子的出片图,都从组装好的段A 图里按连线取。纯函数,不碰引擎。
import { describe, expect, it } from "vitest";

import { buildShotH3ApiWorkflowForRecipe, type ShotH3ApiWorkflowResult } from "./h3-shot-video-workflow";
import { PE_NODE_IDS } from "./h3-prompt-extender";
import {
  buildSancaiExpandGraph,
  injectSancaiExpandedDraft,
  SANCAI_DRAFT_NODE_ID,
  SANCAI_EMPTY_NODE_ID,
} from "./h3-sancai-prompt-extender";
import type { ApiGraph } from "./h3-workflow-shared";
import type { StoryboardItem } from "@/types/studio";

type ApiNode = { class_type: string; inputs: Record<string, unknown> };
type Graph = Record<string, ApiNode>;

/** 首帧 960×544 的 PNG 头(与批处理测试同一份)。 */
const PNG_960_544 = "iVBORw0KGgoAAAANSUhEUgAAA8AAAAIgCAIAAADFh5f6AAAAAElFTkSuQmCC";
const DRAFT = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\nintegrated_multimodal_description: 2D hand-drawn animation. 雨夜石桥。\noverall_soundscape: Rain on stone.\nnon_diegetic_music: N/A";
/** 装回稿子后出片图仍留下的扩写段节点(与实现里的 KEEP_AFTER_INJECT 对得上才一致;这里按节点号逐一写死)。 */
const KEEP_AFTER_INJECT = ["6022", "6031", "6032", "6035", "6036", "6037", "6038"];
/** 出片才用的节点类型:只扩写的图里一个都不该有。 */
const OUTPUT_CLASSES = ["MiniMaxH3ImageToVideo", "MiniMaxH3ReferenceToVideo", "MiniMaxH3NativeAudioLock", "SamplerCustomAdvanced", "SaveVideo", "MyShot", "LoadAudio"];

function shot(): StoryboardItem {
  return {
    id: "sb-chapter-001-001", episodeId: "chapter-001", index: 1, duration: 5, durationTarget: 5,
    prompt: "备用画面描述", videoDesc: "雨夜中的石桥", assetIds: [], lines: "", sound: "远处的雨声",
    mediaRef: { kind: "image", path: "project-file://frame.jpg" },
  } as unknown as StoryboardItem;
}

/** 三采两臂组装一次(扩写开),取段A 图。 */
function stageA(extra: Record<string, unknown> = {}): Graph {
  const built = buildShotH3ApiWorkflowForRecipe(extra.r2v === false ? "my-h3-sancai-i2v" : "my-h3-sancai-r2v", {
    shot: shot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "ambient",
    originProjectId: "proj-1", firstFrameB64: PNG_960_544, resolutionTier: "960p", frameWidth: 960, frameHeight: 544,
    promptExtend: true, ...extra,
  } as never) as ShotH3ApiWorkflowResult;
  return built.apiGraph as Graph;
}

/** 图里连到不存在的节点的输入口(应为空)。 */
function dangling(graph: Graph): string[] {
  return Object.entries(graph).flatMap(([id, node]) => Object.entries(node.inputs)
    .filter(([, value]) => Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && !(value[0] in graph))
    .map(([slot]) => `${id}.${slot}`));
}

const byNumber = (a: string, b: string) => Number(a) - Number(b);
const ids = (graph: Graph) => Object.keys(graph).sort(byNumber);
const expandCore = ["6002", "6003", "6004", "6005", "6006", "6007", "6008", "6009", "6010", "6011", "6012", "6021", "6022", "6025", "6026", "6036", SANCAI_DRAFT_NODE_ID, SANCAI_EMPTY_NODE_ID];

/** 三种形态:只扩写的图的节点清单写死在实物上(说明模板、模板族与图数开关、加载器一路带全;出片侧一个不带)。 */
const SHAPES = [
  {
    label: "首帧臂·无尾帧",
    extra: { r2v: false },
    expand: ["1", "21", "51", "52", "1061", ...expandCore, "6014", "6034"], // 没有尾帧:扩写节点不接图 2,图数开关那一支(6013、6033)不在它的上游
  },
  {
    label: "首帧臂·带尾帧",
    extra: { r2v: false, endFrame: "tail.png" },
    expand: ["1", "21", "31", "51", "52", "1061", ...expandCore, "6013", "6014", "6033", "6034"],
  },
  {
    label: "参考图臂·两张参考",
    extra: { refs: [{ name: "角色甲", kind: "character", imageName: "ref-a.png" }, { name: "道具乙", kind: "prop", imageName: "ref-b.png" }] },
    expand: ["1", "11", "12", "21", "51", "52", "1061", ...expandCore, "6013", "6014", "6033", "6034"],
  },
];

/** 照图上的连线走一遍放行链,算出交给出片节点的最终提示词与「扩写状态」——只认这条链上用到的四种节点。 */
function decidePrompt(graph: Graph, id: string): string {
  const node = graph[id]!;
  const input = (slot: string): unknown => {
    const value = node.inputs[slot];
    return Array.isArray(value) ? decidePrompt(graph, value[0]!) : value;
  };
  if (node.class_type === "PrimitiveStringMultiline") return String(node.inputs.value);
  if (node.class_type === "PrimitiveBoolean") return String(node.inputs.value);
  if (node.class_type === "PreviewAny") return decidePrompt(graph, (node.inputs.source as [string, number])[0]);
  if (node.class_type === "StringCompare") return String(input("string_a") === input("string_b"));
  if (node.class_type === "ComfySwitchNode") {
    const next = input("switch") === "true" ? node.inputs.on_true : node.inputs.on_false;
    return Array.isArray(next) ? decidePrompt(graph, next[0] as string) : String(next);
  }
  throw new Error(`放行链上出现了没预料到的节点 ${id}(${node.class_type})`);
}

describe("只扩写不出片的图(1210)", () => {
  for (const shape of SHAPES) {
    it(`${shape.label}:节点清单、每个节点原样取自段A、末尾两个预览、不带出片侧、零悬空、不改原入参`, () => {
      const a = stageA(shape.extra);
      const before = JSON.stringify(a);
      const expand = buildSancaiExpandGraph(a as ApiGraph) as Graph;
      expect(ids(expand)).toEqual([...shape.expand].sort(byNumber));
      for (const id of shape.expand) {
        if (id === SANCAI_DRAFT_NODE_ID || id === SANCAI_EMPTY_NODE_ID) continue;
        expect(expand[id], id).toEqual(a[id]);
      }
      expect(expand[SANCAI_DRAFT_NODE_ID]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6022", 0] } });
      expect(expand[SANCAI_EMPTY_NODE_ID]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6036", 0] } });
      expect(Object.values(expand).some((node) => OUTPUT_CLASSES.includes(node.class_type))).toBe(false);
      expect(dangling(expand)).toEqual([]);
      expect(JSON.stringify(a)).toBe(before);
    });
  }

  it("带配音参考时:音频参考那一套节点(1005、1063、3045)不出现在只扩写的图里", () => {
    const expand = buildSancaiExpandGraph(stageA({ r2v: false, audioRef: { name: "voice.wav", b64: "UklGRQ==" } }) as ApiGraph) as Graph;
    for (const id of ["1004", "1005", "1063", "3045"]) expect(expand[id]).toBeUndefined();
  });

  it("扩写关的图没有扩写节点:直接报错,不悄悄拼出一张空图", () => {
    expect(() => buildSancaiExpandGraph({ "21": { class_type: "PrimitiveStringMultiline", inputs: { value: "原文" } } })).toThrow("node 6022");
  });

  it("段A 图里的「空稿比对」节点 6036 不是比对节点:报错——只扩写的图要靠它读「是不是空稿」", () => {
    const a = stageA({ r2v: false });
    a["6036"] = { class_type: "PrimitiveStringMultiline", inputs: { value: "冒牌" } };
    expect(() => buildSancaiExpandGraph(a as ApiGraph)).toThrow("node 6036");
  });

  it("段A 图里已有 6039 或 6040:报错,不覆盖别人的节点", () => {
    const a = stageA({ r2v: false });
    a["6039"] = { class_type: "PreviewAny", inputs: { source: ["21", 0] } };
    expect(() => buildSancaiExpandGraph(a as ApiGraph)).toThrow("6039");
  });
});

describe("装回稿子的出片图(1210)", () => {
  for (const shape of SHAPES) {
    it(`${shape.label}:扩写节点换成原样出稿的字符串节点,扩写器的输入侧整段摘掉,其余节点逐字节不变;最终提示词 = 稿子`, () => {
      const a = stageA(shape.extra);
      const before = JSON.stringify(a);
      const injected = injectSancaiExpandedDraft(a as ApiGraph, DRAFT) as Graph;
      // 摘掉的 = 扩写段里不放行的那些 + 扩写器加载器;留下的 = 其余全部(首帧、原文、时长、参考图这些出片还要用)
      const removed: readonly string[] = PE_NODE_IDS.filter((id) => id in a && !KEEP_AFTER_INJECT.includes(id));
      expect(removed.length).toBeGreaterThan(10);
      expect(ids(injected)).toEqual(ids(a).filter((id) => !removed.includes(id)));
      expect(injected["6021"]).toBeUndefined();
      for (const id of ids(injected)) {
        if (id !== "6022") expect(injected[id], id).toEqual(a[id]);
      }
      expect(injected["6022"]).toEqual({ class_type: "PrimitiveStringMultiline", inputs: { value: DRAFT } });
      // 下游连线一个没动:空稿比对与空稿回退仍接扩写节点的出口,三个出片节点仍接提示词选择
      expect(injected["6036"]!.inputs.string_a).toEqual(["6022", 0]);
      expect(injected["6035"]!.inputs.on_false).toEqual(["6022", 0]);
      for (const target of ["2002", "2001", "3031"]) expect(injected[target]!.inputs.prompt).toEqual(["6032", 0]);
      expect(Object.values(injected).some((node) => node.class_type === "CLIPLoader" && node.inputs.clip_name === String(a["6021"]!.inputs.clip_name))).toBe(false);
      expect(dangling(injected)).toEqual([]);
      expect(JSON.stringify(a)).toBe(before);
      // 照连线走一遍:交给出片节点的就是稿子,「扩写状态」是假(用的是扩写稿,不是原文)
      expect(decidePrompt(injected, "6032")).toBe(DRAFT);
      expect(decidePrompt(injected, "6038")).toBe("false");
    });
  }

  it("带配音参考时:音频参考那一套节点原样留着", () => {
    const a = stageA({ r2v: false, audioRef: { name: "voice.wav", b64: "UklGRQ==" } });
    const injected = injectSancaiExpandedDraft(a as ApiGraph, DRAFT) as Graph;
    for (const id of ["1004", "1005", "1063", "3045"]) expect(injected[id], id).toEqual(a[id]);
  });

  it("空稿装不回去:报错(发车链在拿到稿子那一步就该停)", () => {
    expect(() => injectSancaiExpandedDraft(stageA({ r2v: false }) as ApiGraph, "")).toThrow("空稿");
  });

  it("同一张图装两次结果相同;已装回的图再装一次报错(扩写节点已经不是扩写器)", () => {
    const a = stageA({ r2v: false });
    const first = injectSancaiExpandedDraft(a as ApiGraph, DRAFT);
    expect(injectSancaiExpandedDraft(a as ApiGraph, DRAFT)).toEqual(first);
    expect(() => injectSancaiExpandedDraft(first, DRAFT)).toThrow("node 6022");
  });
});
