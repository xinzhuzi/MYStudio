// 分段线提示词扩写(1209):整镜只扩写一次、按多镜头标记切开、拼回标签行。纯函数,不碰引擎。
// 稿子的形状照真引擎的整镜扩写稿(1209 夜实弹那一单,原稿在 .tmp/pe-closeout-1209/engine/e2e-draft.txt):对齐行 +
// 描述字段,后继镜头的标记「[Shot N] At 00:xx.xxx,」跟在上一句台词块之后、同一行(不在行首),末尾声景与配乐两个字段。
import { describe, expect, it } from "vitest";

import { buildShotH3MultisegApiWorkflow } from "./h3-multiseg-video-workflow";
import {
  buildMultisegExpandGraph,
  buildMultisegExpandRawPrompt,
  extractExpandedDescription,
  formatMultisegMarkerTime,
  MULTISEG_DRAFT_NODE_ID,
  resolveMultisegSegmentTexts,
  splitMultisegExpandedDraft,
} from "./h3-multiseg-prompt-extender";
import { buildShotH3MultisegPrompt, withMultisegSegmentTexts, type H3MultisegPromptResult } from "./h3-shot-prompt";
import apiTemplateJson from "./templates/h3-single-shot-template.api.json";
import type { WorkflowNode } from "./h3-workflow-shared";
import type { StoryboardItem } from "@/types/studio";

type ApiNode = { class_type: string; inputs: Record<string, unknown> };
const TEMPLATE = apiTemplateJson as Record<string, ApiNode>;
/** 模板加载那一刻的样子。只扩写的图应当深拷贝模板节点、不原地改模板——每个用到图的用例做完都拿它核一遍
 *  (在用例内部现取「改之前」的快照核不出来:前一个用例已经把模板弄脏,后一个再改也是幂等的)。 */
const TEMPLATE_AT_LOAD = JSON.stringify(TEMPLATE);
/** 只扩写图取自发车模板的扩写段的那条链(节点号)。 */
const CHAIN = ["1", "21", "51", "6002", "6003", "6004", "6005", "6006", "6021", "6022"];

const LINES = "甲：先走。\n乙：我知道。\n甲：小心脚下。\n乙：多谢。";
/** 20 秒两段(10.125 + 9.917 秒),四句台词按段时长整句分配 = 两段各两句(见 h3-shot-prompt.test.ts)。 */
const plan = () => buildShotH3MultisegPrompt({ videoDesc: "雨夜石桥对峙。", durationTarget: 20, lines: LINES, policy: "full" });
/** 整镜扩写稿(形状照真引擎出稿:对齐行 + 描述字段,第 2 段起带多镜头标记,末尾声景与配乐两个字段)。 */
const DRAFT = [
  "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.",
  "",
  "integrated_multimodal_description: [Shot 1] 2D hand-drawn animation. 甲 (S1) says in a low voice: <d>[Chinese] 先走。</d> 乙 (S2) replies: <d>[Chinese] 我知道。</d>",
  "[Shot 2] At 00:10.125, the camera holds on the bridge. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>",
  "overall_soundscape: Rain on stone.",
  "non_diegetic_music: N/A",
].join("\n");

describe("交给扩写器的整镜 raw_prompt(1209)", () => {
  it("各段正文原样;第 2 段起把开头的「[Shot 1] 」换成「多镜头标记 + 同一个连续镜头不切的引语」,时间 = 该段在整镜里的起点", () => {
    const p = plan();
    const [first, second] = buildMultisegExpandRawPrompt(p).split("\n\n");
    expect(first).toBe(p.segments[0]!.text);
    expect(second).toBe(`[Shot 2] At 00:10.125, the same continuous shot goes on without any cut: ${p.segments[1]!.text.slice("[Shot 1] ".length)}`);
    expect(second).toContain("the same continuous shot goes on without any cut: 承接上段结尾画面与人物状态,");
  });

  it("时间写法 00:xx.xxx;三段式第 3 段起点 = 前两段秒数之和,每段起点都带那句引语", () => {
    expect(formatMultisegMarkerTime(10.125)).toBe("00:10.125");
    expect(formatMultisegMarkerTime(0)).toBe("00:00.000");
    expect(formatMultisegMarkerTime(61.5)).toBe("01:01.500");
    const three = buildShotH3MultisegPrompt({ videoDesc: "剑修立于竹林。", durationTarget: 36, policy: "ambient" });
    expect(three.segments).toHaveLength(3);
    const [s1, s2, s3] = three.segments as [H3MultisegPromptResult["segments"][number], H3MultisegPromptResult["segments"][number], H3MultisegPromptResult["segments"][number]];
    const raw = buildMultisegExpandRawPrompt(three);
    expect(raw).toContain(`[Shot 2] At ${formatMultisegMarkerTime(Number(s1.secondsText))}, the same continuous shot goes on without any cut: 承接上段结尾画面与人物状态,`);
    expect(raw).toContain(`[Shot 3] At ${formatMultisegMarkerTime(Number(s1.secondsText) + Number(s2.secondsText))}, the same continuous shot goes on without any cut: 承接上段结尾画面与人物状态,`);
    expect(s3.text.startsWith("[Shot 1] ")).toBe(true); // 原计划的段正文不动,只是交给扩写器时换了头
  });
});

describe("只扩写不出片的图(1209)", () => {
  const graph = () => buildMultisegExpandGraph(plan(), "my-shot-h3-sb-1.jpg");

  it("节点全部取自发车模板的扩写段(类型逐个相同),多出来的只有读稿预览节点;模板本身不被原地改", () => {
    const g = graph();
    expect(Object.keys(g).sort()).toEqual([...CHAIN, MULTISEG_DRAFT_NODE_ID].sort());
    for (const [id, node] of Object.entries(g)) {
      if (id === MULTISEG_DRAFT_NODE_ID) continue;
      expect(node.class_type, id).toBe(TEMPLATE[id]!.class_type);
    }
    expect(g[MULTISEG_DRAFT_NODE_ID]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6022", 0] } });
    expect(JSON.stringify(TEMPLATE)).toBe(TEMPLATE_AT_LOAD);
  });

  it("与模板只差登记过的几处:首帧名、整镜 raw_prompt、整镜总帧、画幅直填;扩写节点直取首帧族说明、只接首帧", () => {
    const p = plan();
    const g = graph();
    const expected: Record<string, Record<string, unknown>> = {};
    for (const id of CHAIN) expected[id] = JSON.parse(JSON.stringify(TEMPLATE[id]!.inputs)) as Record<string, unknown>;
    expected["1"]!.image = "my-shot-h3-sb-1.jpg";
    expected["21"]!.value = buildMultisegExpandRawPrompt(p);
    expected["51"]!.value = p.segments.reduce((sum, segment) => sum + segment.frames, 0);
    expected["6005"]!["values.a"] = ["51", 0];
    for (const id of ["6003", "6004"]) {
      expected[id]!["values.a"] = 960;
      expected[id]!["values.b"] = 544;
    }
    expected["6022"]!.prompt = ["6006", 0];
    expected["6022"]!["images.image1"] = ["1", 0];
    delete expected["6022"]!["images.image2"];
    delete expected["6022"]!["images.image3"];
    const actual = Object.fromEntries(CHAIN.map((id) => [id, g[id]!.inputs]));
    expect(actual).toEqual(expected);
    expect(JSON.stringify(TEMPLATE)).toBe(TEMPLATE_AT_LOAD);
  });

  it("没有悬空连线;没有存盘与回写节点;加载器与采样参数就是三采线扩写节点的那一套", () => {
    const g = graph();
    for (const [id, node] of Object.entries(g)) {
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value) && value.length === 2 && typeof value[0] === "string") expect(g[value[0] as string], `${id} 连到不存在的节点`).toBeDefined();
      }
    }
    expect(Object.values(g).some((node) => /^(Save|MyShot|PreviewImage|PreviewVideo|LoadAudio)/.test(node.class_type))).toBe(false);
    expect(g["6021"]!.inputs).toEqual(TEMPLATE["6021"]!.inputs);
    for (const key of Object.keys(TEMPLATE["6022"]!.inputs)) {
      if (!/^(prompt|images\.)/.test(key)) expect(g["6022"]!.inputs[key], key).toEqual(TEMPLATE["6022"]!.inputs[key]);
    }
  });
});

describe("整镜扩写稿 → 各段正文(1209)", () => {
  it("取描述字段:到声景字段为止;缺这个字段 = 空串", () => {
    expect(extractExpandedDescription(DRAFT)).toBe(
      "[Shot 1] 2D hand-drawn animation. 甲 (S1) says in a low voice: <d>[Chinese] 先走。</d> 乙 (S2) replies: <d>[Chinese] 我知道。</d>\n[Shot 2] At 00:10.125, the camera holds on the bridge. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>",
    );
    expect(extractExpandedDescription("overall_soundscape: 只有声音")).toBe("");
    // 字段紧挨着写(不空行)也认
    expect(extractExpandedDescription("integrated_multimodal_description: [Shot 1] A.\noverall_soundscape: x")).toBe("[Shot 1] A.");
  });

  it("按标记切开:每段以「[Shot 1] 」起头,非首段带承接语;拼回后标签行、秒文本、声景与原计划逐字相同,只换了段正文", () => {
    const p = plan();
    const texts = splitMultisegExpandedDraft(DRAFT, p);
    expect(texts).toEqual([
      "[Shot 1] 2D hand-drawn animation. 甲 (S1) says in a low voice: <d>[Chinese] 先走。</d> 乙 (S2) replies: <d>[Chinese] 我知道。</d>",
      "[Shot 1] 承接上段结尾画面与人物状态,the camera holds on the bridge. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>",
    ]);
    const reassembled = withMultisegSegmentTexts(p, texts!);
    expect(reassembled.longPrompt).toBe(`段1:10.125秒\n${texts![0]}\n\n段2:9.917秒\n${texts![1]}\n\noverall_soundscape: ${p.soundscape}`);
    expect(reassembled.segments.map((segment) => [segment.index, segment.secondsText, segment.frames])).toEqual(p.segments.map((segment) => [segment.index, segment.secondsText, segment.frames]));
    // 扩写稿自己已经带上承接语的,不重复加
    const echoed = DRAFT.replace("[Shot 2] At 00:10.125, the camera holds", "[Shot 2] At 00:10.125, 承接上段结尾画面与人物状态,the camera holds");
    expect(splitMultisegExpandedDraft(echoed, p)![1]).toBe("[Shot 1] 承接上段结尾画面与人物状态,the camera holds on the bridge. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>");
  });

  it("三段式:两个标记都对得上才切得出;标记后有没有逗号都认", () => {
    const three = buildShotH3MultisegPrompt({ videoDesc: "剑修立于竹林。", durationTarget: 36, policy: "ambient" });
    const [s1, s2] = three.segments;
    const draft = [
      "integrated_multimodal_description: [Shot 1] First part.",
      `[Shot 2] At ${formatMultisegMarkerTime(Number(s1!.secondsText))}, Second part.`,
      `[Shot 3] At ${formatMultisegMarkerTime(Number(s1!.secondsText) + Number(s2!.secondsText))} Third part without comma.`,
      "overall_soundscape: Wind.",
    ].join("\n");
    expect(splitMultisegExpandedDraft(draft, three)).toEqual([
      "[Shot 1] First part.",
      "[Shot 1] 承接上段结尾画面与人物状态,Second part.",
      "[Shot 1] 承接上段结尾画面与人物状态,Third part without comma.",
    ]);
  });

  it("真实稿形:后继镜头的标记跟在上一句台词块之后、同一行(不在行首),照样切得开", () => {
    const real = [
      "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.",
      "",
      "integrated_multimodal_description: [Shot 1] 2D hand-drawn animation. 甲 (S1) says in a low voice: <d>[Chinese] 先走。</d> 乙 (S2) replies: <d>[Chinese] 我知道。</d> [Shot 2] At 00:10.125, the camera remains fixed. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>",
      "overall_soundscape: Rain on stone.",
      "non_diegetic_music: N/A",
    ].join("\n");
    expect(splitMultisegExpandedDraft(real, plan())).toEqual([
      "[Shot 1] 2D hand-drawn animation. 甲 (S1) says in a low voice: <d>[Chinese] 先走。</d> 乙 (S2) replies: <d>[Chinese] 我知道。</d>",
      "[Shot 1] 承接上段结尾画面与人物状态,the camera remains fixed. 甲 (S1) says: <d>[Chinese] 小心脚下。</d> 乙 (S2) says: <d>[Chinese] 多谢。</d>",
    ]);
  });

  it("对不上分段计划就切不出来(返回 null):空稿 / 缺描述字段 / 缺首标记 / 没有标记 / 标记多一个 / 时间不对 / 段序不对 / 台词被改动 / 混进标签行 / 某段为空", () => {
    const p = plan();
    // 每一份都是完整的稿子(带描述字段),只弄坏要验的那一处——否则会因为是「缺描述字段」而切不出来,验不到这一道门
    const bad: Array<[string, string]> = [
      ["空稿", ""],
      ["只有空白", "  \n "],
      ["缺描述字段", "overall_soundscape: Rain."],
      ["缺首标记(「[Shot 1] 」被吃掉)", DRAFT.replace("integrated_multimodal_description: [Shot 1] 2D", "integrated_multimodal_description: 2D")],
      ["没有标记(两段并成一段)", DRAFT.replace("[Shot 2] At 00:10.125,", "")],
      ["标记多一个", DRAFT.replace("overall_soundscape:", "[Shot 3] At 00:15.000, Extra.\noverall_soundscape:")],
      ["时间不对", DRAFT.replace("00:10.125", "00:10.000")],
      ["段序不对", DRAFT.replace("[Shot 2]", "[Shot 3]")],
      ["台词被改动", DRAFT.replace("<d>[Chinese] 多谢。</d>", "<d>[Chinese] 谢谢。</d>")],
      ["混进标签行(标记之后同一行)", DRAFT.replace("the camera holds", "段3:5.000秒\nthe camera holds")],
      ["混进标签行(句子中间)", DRAFT.replace("the camera holds", "the shot splits at 段3:5.000秒 and the camera holds")],
      // 插件切标签认的写法很宽:行首(允许空白)「段 + 数字」就算标签行,时长怎么写都行——这些都得挡在拼回之前,否则插件会多切出一段
      ["混进标签行(行首·标准写法)", DRAFT.replace("the camera holds", "\n段3:5.000秒\nthe camera holds")],
      ["混进标签行(行首·只写 5s)", DRAFT.replace("the camera holds", "\n段3:5s\nthe camera holds")],
      ["混进标签行(行首·全角冒号)", DRAFT.replace("the camera holds", "\n段3：5秒\nthe camera holds")],
      ["混进标签行(行首·空格代替冒号)", DRAFT.replace("the camera holds", "\n段3 5秒\nthe camera holds")],
      ["混进标签行(行首·时长与「秒」之间有空格)", DRAFT.replace("the camera holds", "\n段3:5.000 秒\nthe camera holds")],
      ["混进标签行(行首·不带时长)", DRAFT.replace("the camera holds", "\n段3 the camera turns\nthe camera holds")],
      ["混进标签行(行首·前面有空格)", DRAFT.replace("the camera holds", "\n  段3:5秒\nthe camera holds")],
      // 插件那边的正则是 Python 的,「\d」连全角数字也认——这里也得认
      ["混进标签行(行首·全角数字)", DRAFT.replace("the camera holds", "\n段３:5秒\nthe camera holds")],
    ];
    for (const [why, draft] of bad) {
      // 「行首」各例里,确有一行以「段 + 数字(含全角)」起头;另两例(同一行、句子中间)没有——否则验的不是各自那一道门
      const hasTagLine = draft.split("\n").some((line) => /^[ \t]*段\p{Nd}+/u.test(line));
      expect(hasTagLine, why).toBe(why.startsWith("混进标签行(行首"));
    }
    for (const [why, draft] of bad) {
      expect(draft).not.toBe(DRAFT); // 替换确实改到了稿子
      expect(splitMultisegExpandedDraft(draft, p), why).toBeNull();
    }
    // 某段为空(无台词的两段计划,单独验这一道门)
    const silent = buildShotH3MultisegPrompt({ videoDesc: "剑修立于竹林。", durationTarget: 20, policy: "ambient" });
    expect(splitMultisegExpandedDraft("integrated_multimodal_description: [Shot 1] Only the first part. [Shot 2] At 00:10.125,", silent)).toBeNull();
  });

  it("切不出来时整镜退回 App 原文的各段正文(调用方留痕);切得出就不退回", () => {
    const p = plan();
    expect(resolveMultisegSegmentTexts("", p)).toEqual({ texts: p.segments.map((segment) => segment.text), fellBack: true });
    expect(resolveMultisegSegmentTexts(DRAFT, p)).toMatchObject({ fellBack: false });
    expect(resolveMultisegSegmentTexts(DRAFT, p).texts).toHaveLength(2);
  });
});

describe("分段组装器接受换一份段正文(1209):在役分段工作流不动,只换提示词", () => {
  const makeShot = () => ({
    id: "sb-chapter-001-001", episodeId: "chapter-001", index: 1, trackKey: "main", trackId: "track-1",
    duration: 20, durationTarget: 20, prompt: "备用画面描述", videoDesc: "雨夜中的石桥", assetIds: [], lines: "",
    sound: "远处的雨声", mediaRef: { kind: "image" as const, path: "project-file://frame.jpg" },
    shotSemantics: { sceneViewpointId: "bridge", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨幕落下", actionOut: "水面泛起涟漪" },
  }) as unknown as StoryboardItem;
  const input = { shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" as const };
  const uiPrompt = (ui: Record<string, unknown>) => (ui.nodes as WorkflowNode[]).find((node) => node.id === 100)!.widgets_values![0];

  it("不传 = 原行为,结果里带一份分段计划(最后用的长提示词);传了只换段正文——出片图 100/3030、界面图 100、分段计划四处逐字一致,帧数与秒数不变", () => {
    const base = buildShotH3MultisegApiWorkflow(input);
    expect(base.multisegPrompt.longPrompt).toContain("段1:10.125秒\n[Shot 1] 雨夜中的石桥"); // 这一单没有英译物料,描述取中文原文
    expect(base.multisegPrompt.longPrompt).toBe(base.apiGraph["100"]!.inputs.long_prompt);
    const texts = ["[Shot 1] EXPANDED ONE", "[Shot 1] 承接上段结尾画面与人物状态,EXPANDED TWO"];
    const expanded = buildShotH3MultisegApiWorkflow({ ...input, segmentTexts: texts });
    const expected = `段1:10.125秒\n[Shot 1] EXPANDED ONE\n\n段2:9.917秒\n[Shot 1] 承接上段结尾画面与人物状态,EXPANDED TWO\n\noverall_soundscape: ${base.multisegPrompt.soundscape}`;
    expect(expanded.apiGraph["100"]!.inputs.long_prompt).toBe(expected);
    expect(expanded.apiGraph["3030"]!.inputs.value).toBe(expected);
    expect(uiPrompt(expanded.uiWorkflow)).toBe(expected);
    expect(expanded.multisegPrompt.longPrompt).toBe(expected);
    expect(expanded.multisegPrompt.segments.map((segment) => segment.text)).toEqual(texts);
    expect(expanded.report).toEqual(base.report);
    expect(expanded.apiGraph["3031"]!.inputs.length).toBe(base.apiGraph["3031"]!.inputs.length);
    expect(uiPrompt(base.uiWorkflow)).toBe(base.multisegPrompt.longPrompt);
  });

  it("段正文份数与分段计划对不上 → 抛错,不静默", () => {
    expect(() => buildShotH3MultisegApiWorkflow({ ...input, segmentTexts: ["[Shot 1] 只有一份"] })).toThrow(/1 份与分段计划 2 段对不上/);
  });

  it("换上的段正文把计划台词弄丢了 → 过不了文案逐字自检门(照旧抛大白话)", () => {
    const talking = { ...input, shot: { ...makeShot(), lines: "甲：先走。", index: 3 } as StoryboardItem };
    expect(() => buildShotH3MultisegApiWorkflow({ ...talking, segmentTexts: ["[Shot 1] 没有台词", "[Shot 1] 承接上段结尾画面与人物状态,也没有"] }))
      .toThrow(/文案逐字自检未通过.*S03.*「先走。」/);
  });
});
