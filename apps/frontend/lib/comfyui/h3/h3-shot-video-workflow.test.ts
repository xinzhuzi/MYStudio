import { describe, expect, it, vi } from "vitest";

import apiTemplate from "./templates/h3-shot-template.api.json";
import fasth3ApiTemplate from "./templates/fasth3-shot-template.api.json";
import multisegTemplateJson from "./templates/h3-multiseg-template.json";
import multisegApiTemplate from "./templates/h3-multiseg-template.api.json";
// 1123 D17:记账界面图 = 本画布件原件 + App 专用三节点(生成器 build/scripts/multiseg_ui_template_build.py)
import multisegCanvasJson from "../../../../backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/一镜到底-分段.json";
import { H3_WORKFLOW_RECIPES, batchDispatchableH3Recipes } from "./h3-workflow-recipes";
import { h3DescEnSourceSha256 } from "./h3-desc-en";
import type { StoryboardH3DescEn, StoryboardItem } from "@/types/studio-storyboard-types";
import {
  DEFAULT_H3_RECIPE_ID,
  assertH3TemplateIntegrity, SANCAI_CANVAS_ANCHORS,
  buildShotH3ApiWorkflow,
  buildShotH3ApiWorkflowForRecipe,
  buildShotH3MultisegApiWorkflow,
  buildShotH3RefWorkflow,
  buildShotH3Workflow,
  h3ApiTemplateRecipeIds,
  h3BatchDispatchableRecipeIds,
  resolveH3ShotTimeoutS,
} from "./h3-shot-video-workflow";

const api = apiTemplate as unknown as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const fasth3Api = fasth3ApiTemplate as unknown as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const multisegApi = multisegApiTemplate as unknown as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
type UiLink = [number, number, number, number, number, string];
type UiNode = { id: number; type: string; mode?: number; pos?: number[]; size?: number[]; widgets_values?: unknown[]; properties?: Record<string, unknown>; inputs?: Array<{ name: string; link: number | null }> };
const multisegTemplate = multisegTemplateJson as unknown as { nodes: UiNode[]; links: UiLink[] };
const multisegCanvas = multisegCanvasJson as unknown as { nodes: UiNode[]; links: UiLink[] };
// 1123 D17:记账界面图里有意取「执行图值」而非「画布件值」的控件位(节点号 → { 控件位: API 输入键 })。
// 画布件在这几处与执行图取值不同(各有来历,见生成器 API_ALIGNED 注),界面图是排障时打开的图,
// 执行的是什么就显示什么。本表与生成器 API_ALIGNED 是同一张表的两份,改一处须改两处。
const MULTISEG_UI_API_ALIGNED: Record<number, Record<number, string>> = {
  5011: { 11: "identity_threshold", 16: "identity_model" },
  5023: { 1: "bit_depth", 3: "chroma_subsampling" },
  5025: { 1: "bit_depth", 3: "chroma_subsampling" },
};

function makeShot(overrides: Record<string, unknown> = {}) {
  return {
    id: "sb-chapter-001-001",
    episodeId: "chapter-001",
    index: 1,
    trackKey: "main",
    trackId: "track-1",
    duration: 5,
    durationTarget: 5,
    prompt: "备用画面描述",
    videoDesc: "雨夜中的石桥",
    assetIds: [],
    lines: "",
    sound: "远处的雨声",
    mediaRef: { kind: "image" as const, path: "project-file://frame.jpg" },
    shotSemantics: {
      sceneViewpointId: "bridge",
      personFree: true,
      visibleCharacters: [],
      visibleProps: [],
      actionIn: "雨幕落下",
      actionOut: "水面泛起涟漪",
    },
    ...overrides,
  };
}

function nodeWidgets(ui: Record<string, unknown>, id: number): unknown[] {
  const nodes = ui.nodes as Array<{ id: number; widgets_values?: unknown[] }>;
  return nodes.find((node) => node.id === id)?.widgets_values ?? [];
}

describe.each(["i2v", "ref", "multiseg"] as const)("explicit speech mode through %s workflow", (kind) => {
  function assemble(speechMode: unknown, lines: string): string {
    const input = { shot: makeShot({ speechMode, lines }), chapterId: "c", chapterLabel: "章", policy: "full" as const };
    if (kind === "multiseg") return String(buildShotH3MultisegApiWorkflow(input).apiGraph["100"].inputs.long_prompt);
    const result = kind === "ref" ? buildShotH3RefWorkflow({ ...input, refs: [] }) : buildShotH3Workflow(input);
    return String(nodeWidgets(result.ui, 14)[0]);
  }

  it("preserves scene sound and closed lips for explicit none", () => {
    const prompt = assemble("none", "无有词声");
    expect(prompt).toContain("overall_soundscape: 远处的雨声");
    expect(prompt).toContain("lips stay closed");
    expect(prompt).not.toContain("<d>");
    expect(prompt).not.toContain("无有词声");
  });

  it.each([
    ["none", "甲：先走。", "无有词声"],
    ["mute", "", "speechMode"],
    [null, "", "speechMode"],
    [0, "", "speechMode"],
  ])("rejects persisted mode %s rather than dropping it", (mode, lines, error) => {
    expect(() => assemble(mode, lines as string)).toThrow(error as string);
  });
});

describe.each([
  ["I2V", buildShotH3Workflow],
  ["Ref2VA", (input: Parameters<typeof buildShotH3Workflow>[0]) => buildShotH3RefWorkflow({ ...input, refs: [] })],
] as const)("%s serialized widget contract", (_name, build) => {
  it("keeps resolution identical for positional and named consumers", () => {
    const { ui } = build({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章" });
    const nodes = ui.nodes as Array<{ type: string; widgets_values: unknown[]; widgets_values_named: Record<string, unknown> }>;
    const selector = nodes.find((node) => node.type === "ResolutionSelector")!;
    expect(selector.widgets_values_named).toMatchObject({
      aspect_ratio: selector.widgets_values[0],
      megapixels: selector.widgets_values[1],
      multiple: selector.widgets_values[2],
    });
    expect(selector.widgets_values_named.megapixels).toBe(0.98);
  });

  it("keeps preview model selection identical for both consumers", () => {
    const { ui } = build({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章" });
    const nodes = ui.nodes as Array<{ type: string; widgets_values: unknown[]; widgets_values_named: Record<string, unknown> }>;
    const preview = nodes.find((node) => node.type === "ModelPreviewOverrideKJ")!;
    expect(preview.widgets_values_named.tiny_vae).toBe(preview.widgets_values[5]);
  });
});

describe("buildShotH3Workflow", () => {
  it("captures origin in the queued anchor without changing widget positions", () => {
    for (const build of [buildShotH3Workflow, (input: Parameters<typeof buildShotH3Workflow>[0]) => buildShotH3RefWorkflow({ ...input, refs: [] })]) {
      const result = build({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "章", originProjectId: "project-a" });
      const anchor = (result.ui.nodes as Array<{ id: number; properties: Record<string, unknown> }>).find((node) => node.id === 100);
      expect(anchor?.properties.myOriginProjectId).toBe("project-a");
      expect(anchor?.properties.myOriginEpisodeId).toBe("chapter-001");
      expect(nodeWidgets(result.ui, 100)).toHaveLength(4);
    }
  });
  it("injects prompt, snapped seconds, image names, prefix, and anchor data", () => {
    const result = buildShotH3Workflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜" });
    const nodes = result.ui.nodes as Array<Record<string, unknown>>;
    const byId = new Map(nodes.map((node) => [node.id, node]));

    expect(result.name).toBe("MY-单镜视频 · 第一章 雨夜 · S01");
    expect(result.report).toMatchObject({ shot: 1, frames: 124, policy: "ambient" });
    expect(nodeWidgets(result.ui, 14)[0]).toContain("integrated_multimodal_description:");
    expect(nodeWidgets(result.ui, 20)[0]).toBe(124 / 24);
    expect(nodeWidgets(result.ui, 9)[0]).toBe("my-shot-h3-sb-chapter-001-001.jpg");
    expect(nodeWidgets(result.ui, 4)[0]).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient");
    expect(String(nodeWidgets(result.ui, 4)[0])).not.toContain("video/漫影_S");
    expect(nodeWidgets(result.ui, 100)).toEqual(["sb-chapter-001-001", "S01", "雨夜中的石桥", "图✓"]);
    expect(byId.get(100)?.properties).toMatchObject({ myPreview: "my-shot-h3-sb-chapter-001-001.jpg" });
    expect((byId.get(4)?.outputs as Array<{ links?: number[] }>)[0]?.links).toContain(70);
    expect((byId.get(100)?.inputs as Array<{ name?: string }>)[0]?.name).toBe("video");
  });

  it("uses prompt as the description fallback and remains deterministic", () => {
    const shot = makeShot({ videoDesc: "", prompt: "一盏灯在风中摇晃", duration: 8, durationTarget: undefined });
    const first = buildShotH3Workflow({ shot, chapterId: "chapter-002", chapterLabel: "第二章" });
    const second = buildShotH3Workflow({ shot, chapterId: "chapter-002", chapterLabel: "第二章" });
    expect(first).toEqual(second);
    expect(first.report.frames).toBe(192);
    expect(nodeWidgets(first.ui, 14)[0]).toContain("一盏灯在风中摇晃");
  });

  it("fails fast when a required template punch hole drifts", () => {
    expect(() => assertH3TemplateIntegrity({ nodes: [] })).toThrow("h3-shot-template drift");
  });

  it("locks the single-stage direct-output graph per 09-14 late rulings (no upscale, no tail frame)", () => {
    const result = buildShotH3Workflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜" });
    const nodes = result.ui.nodes as Array<{ id: number; type: string; mode?: number; widgets_values?: unknown[] }>;
    const types = nodes.map((node) => node.type);
    // 裁定一:超分不进工作流——单段直出,无放大/AV 拼拆链
    expect(types).not.toContain("MinimaxH3LatentUpscaler3D");
    expect(types).not.toContain("LTXVSeparateAVLatent");
    expect(types).not.toContain("LTXVConcatAVLatent");
    expect(types.filter((type) => type === "MiniMaxH3ImageToVideo")).toHaveLength(1);
    expect(types.filter((type) => type === "SamplerCustomAdvanced")).toHaveLength(1);
    // 裁定二:I2V 单图——尾帧槽(节点 10)不存在;首帧节点 9 激活;selector 原生档 0.98
    expect(nodes.some((node) => node.id === 10)).toBe(false);
    expect(nodes.find((node) => node.id === 9)?.mode).toBe(0);
    const selector = nodes.find((node) => node.type === "ResolutionSelector");
    expect(selector?.widgets_values?.[1]).toBe(0.98);
    // 实弹教训(09-14 E2E):tiny_vae 引擎列表只有 ['none'],taeh3 值会被
    // /prompt 验证整图打回(Output will be ignored)——预览加速模型锁 'none'
    const preview = nodes.find((node) => node.type === "ModelPreviewOverrideKJ");
    expect(preview?.widgets_values).toContain("none");
    expect(preview?.widgets_values).not.toContain("taeh3.safetensors");
  });

  it("maps storyboard shotSize/cameraMove vocabulary into the H3 prompt (09-14 upstream alignment)", () => {
    const base = makeShot();
    const shot = makeShot({
      shotSemantics: { ...base.shotSemantics, cameraMove: "缓推", shotSize: "近景" },
    });
    const result = buildShotH3Workflow({ shot, chapterId: "chapter-001", chapterLabel: "第一章 雨夜" });
    const prompt = String(nodeWidgets(result.ui, 14)[0]);
    expect(prompt).toContain("Push In");
    expect(prompt).toContain("近景");
  });
});

describe("h3-shot-template.api.json 契约(PRD §5.1,1027 API 化脚本产物)", () => {
  it("API 节点数=27(31 UI 节点 − 4 MarkdownNote;MarkdownNote 为 UI 专属节点不在 object_info)", () => {
    expect(Object.keys(api)).toHaveLength(27);
    expect(Object.keys(api).map(Number).sort((a, b) => a - b)).toEqual([
      2, 3, 4, 6, 7, 8, 9, 13, 14, 16, 17, 20, 21, 22, 23, 26, 29, 33, 34, 36, 37, 40, 41, 42, 43, 48, 100,
    ]);
  });

  it("锚字段在位且类型对(实锚:14 文本锚=value 非 text;20.value 为 number)", () => {
    expect(api["14"].class_type).toBe("PrimitiveStringMultiline");
    expect(api["14"].inputs.value).toEqual(expect.any(String));
    expect(api["20"].class_type).toBe("PrimitiveFloat");
    expect(api["20"].inputs.value).toEqual(expect.any(Number));
    expect(api["9"].class_type).toBe("LoadImage");
    expect(api["9"].inputs.image).toEqual(expect.any(String));
    expect(api["4"].class_type).toBe("SaveVideo");
    expect(api["4"].inputs.filename_prefix).toEqual(expect.any(String));
    expect(api["100"].class_type).toBe("MyShot");
    expect(api["16"].class_type).toBe("MiniMaxH3ImageToVideo");
  });

  it("生成链与回收链在位:16 吃 14/9/23,MyShot video 直连 SaveVideo(组装器 connectVideoWriteback 同源)", () => {
    expect(api["16"].inputs.prompt).toEqual(["14", 0]);
    expect(api["16"].inputs.first_frame).toEqual(["9", 0]);
    expect(api["16"].inputs.length).toEqual(["23", 1]);
    expect("width" in api["16"].inputs).toBe(true);
    expect("height" in api["16"].inputs).toBe(true);
    expect(api["100"].inputs.video).toEqual(["4", 0]);
    for (const key of ["shot_id", "label", "description", "media_status"]) {
      expect(key in api["100"].inputs).toBe(true);
    }
  });
});

describe("my-pika-fl2v-24 派发回归(1112 深读实雷修:生成器=131 非 16)", () => {
  it("端到端组装不抛错且 131 生成器宽高直填(480p=608×352)", () => {
    const result = buildShotH3ApiWorkflowForRecipe("my-pika-fl2v-24", {
      shot: makeShot(),
      chapterId: "chapter-001",
      chapterLabel: "第一章 雨夜",
      originProjectId: "project-a",
      resolutionTier: "480p",
    });
    expect(result.apiGraph["131"]).toMatchObject({ class_type: "MiniMaxH3ImageToVideo" });
    expect(result.apiGraph["131"].inputs.width).toBe(608);
    expect(result.apiGraph["131"].inputs.height).toBe(352);
    expect(String(result.apiGraph["4"].inputs.filename_prefix).split("/")).toHaveLength(5);
  });
});

describe("buildShotH3ApiWorkflow(PRD §5.2 C3 标量出厂直填,通道B 批量派发真身)", () => {  it("apiGraph 出厂直填与画布档逐字同源(prompt/prefix/imageName/MyShot 四字段/report)", () => {
    const result = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a" });
    const uiNodes = result.uiWorkflow.nodes as Array<{ id: number; widgets_values?: unknown[]; properties?: Record<string, unknown> }>;
    const uiWidget = (id: number) => uiNodes.find((node) => node.id === id)?.widgets_values?.[0];

    expect(result.apiGraph["14"].inputs.value).toBe(uiWidget(14));
    expect(String(result.apiGraph["14"].inputs.value)).toContain("integrated_multimodal_description:");
    expect(result.apiGraph["20"].inputs.value).toBe(124 / 24);
    expect(typeof result.apiGraph["20"].inputs.value).toBe("number");
    expect(result.apiGraph["4"].inputs.filename_prefix).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient");
    expect(String(result.apiGraph["4"].inputs.filename_prefix).split("/")).toHaveLength(5);
    expect(result.apiGraph["9"].inputs.image).toBe("my-shot-h3-sb-chapter-001-001.jpg");
    expect(result.apiGraph["100"].inputs).toMatchObject({
      shot_id: "sb-chapter-001-001",
      label: "S01",
      description: "雨夜中的石桥",
      media_status: "图✓",
      video: ["4", 0],
    });
    expect(result.report).toMatchObject({ shot: 1, frames: 124, policy: "ambient" });
    // uiWorkflow=画布档同源 UI 图,MyShot properties 三键已注入(直接作 extraPngInfo.workflow 附件)
    expect(uiNodes.find((node) => node.id === 100)?.properties).toMatchObject({
      myOriginProjectId: "project-a",
      myPreview: "my-shot-h3-sb-chapter-001-001.jpg",
      myOriginEpisodeId: "chapter-001",
    });
  });

  it("宽高随档直填:缺省 960p=1344×768,480p=608×352(覆盖出厂 ResolutionSelector link,N11)", () => {
    const nine = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(nine.apiGraph["16"].inputs.width).toBe(1344);
    expect(nine.apiGraph["16"].inputs.height).toBe(768);
    const four = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", resolutionTier: "480p" });
    expect(four.apiGraph["16"].inputs.width).toBe(608);
    expect(four.apiGraph["16"].inputs.height).toBe(352);
    // 克隆出厂:两次组装互不污染
    expect(nine.apiGraph["16"].inputs.width).toBe(1344);
  });

  it("images 通道:带 b64 恰一项 9.image;无 b64 空数组且 9 节点填占位名", () => {
    const withB64 = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", firstFrameB64: "aGVsbG8=" });
    expect(withB64.images).toEqual([{ key: "9.image", name: "my-shot-h3-sb-chapter-001-001.jpg", b64: "aGVsbG8=" }]);
    const noB64 = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(noB64.images).toEqual([]);
    expect(noB64.apiGraph["9"].inputs.image).toBe("my-shot-h3-sb-chapter-001-001.jpg");
  });

  it("文案自检门失败抛大白话错误(mock 改写环节吞词,同画布档口径)", async () => {
    vi.resetModules();
    vi.doMock("./h3-shot-prompt", async (importOriginal) => {
      const actual = await importOriginal<typeof import("./h3-shot-prompt")>();
      return {
        ...actual,
        buildShotH3Prompt: () => ({ prompt: "integrated_multimodal_description: 场景描述(台词被改写环节吞掉)", seconds: 5, lengthFrames: 124 }),
      };
    });
    try {
      const { buildShotH3ApiWorkflow: buildMocked } = await import("./h3-shot-video-workflow");
      const shot = makeShot({ lines: "甲：先走。", index: 3 });
      expect(() => buildMocked({ shot, chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" })).toThrow(/文案逐字自检未通过.*S03.*「先走。」/);
    } finally {
      vi.doUnmock("./h3-shot-prompt");
    }
  });
});

describe("H3 工作流注册表(PRD §4,可切换核心;C1 二态+resolutionTiers 数组)", () => {
  it("id 唯一", () => {
    const ids = H3_WORKFLOW_RECIPES.map((recipe) => recipe.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ready 件必备 apiTemplate+myShot 锚+非空 resolutionTiers(r2v 件免 myShot——1101 直投禁令,回收走五段前缀+result 回流)", () => {
    for (const recipe of H3_WORKFLOW_RECIPES) {
      if (recipe.status !== "ready") continue;
      expect(recipe.apiTemplate).toBeTruthy();
      if (recipe.inputMode !== "r2v") {
        expect(recipe.anchors?.myShot).toBeTruthy();
      } else {
        expect(recipe.anchors?.savePrefix).toBeTruthy(); // r2v 回收锚=五段前缀
      }
      expect(recipe.resolutionTiers.length).toBeGreaterThan(0);
    }
  });

  it("批量可派发集合只含 ready 件(unverified/needs-unfreeze/cloud-paid 一律不入;multiseg 二期升级 ready)", () => {
    const batch = batchDispatchableH3Recipes();
    expect(batch.map((recipe) => recipe.id)).toEqual(["my-h3-i2v-31", "my-pika-fl2v-24", "my-pika-ref2v-20", "my-h3-multiseg", "my-h3-sancai-r2v", "my-h3-sancai-i2v"]);
    for (const excluded of ["guding-480p-direct", "guding-960p-refine", "official-i2v-480p", "my-fasth3-i2v-27", "my-fasth3-t2v-26", "api-flf2v-480p", "api-r2v-480p", "api-t2v-480p"]) {
      expect(batch.some((recipe) => recipe.id === excluded)).toBe(false);
    }
  });

  it("首发件锚=object_info 实锚(14.value 非 text;漂移即红)", () => {
    const ready = H3_WORKFLOW_RECIPES.find((recipe) => recipe.id === "my-h3-i2v-31");
    expect(ready?.anchors).toMatchObject({
      prompt: "14.value",
      seconds: "20.value",
      firstFrame: "9.image",
      resolution: ["16.width", "16.height"],
      savePrefix: "4.filename_prefix",
      myShot: "100",
    });
  });

  it("注入层硬门(§4.3.1):ready 件锚字段全部在 API 图中", () => {
    const ready = H3_WORKFLOW_RECIPES.find((recipe) => recipe.id === "my-h3-i2v-31")!;
    const anchors = ready.anchors!;
    const fields = [anchors.prompt, anchors.seconds, anchors.firstFrame, anchors.savePrefix, ...(anchors.resolution ?? [])].filter(
      (field): field is string => Boolean(field),
    );
    for (const field of fields) {
      const [nodeId, key] = field.split(".");
      expect(api[nodeId]?.inputs[key], field).not.toBeUndefined();
    }
    expect(api[anchors.myShot!].class_type).toBe("MyShot");
  });
});

describe("buildShotH3RefWorkflow (09-14-h3-ref2va-line)", () => {
  it("activates ref slots per assets and injects the six-section prompt", () => {
    const result = buildShotH3RefWorkflow({
      shot: makeShot(),
      chapterId: "chapter-001",
      chapterLabel: "第一章 雨夜",
      refs: [
        { name: "独孤剑尘", kind: "character", imageName: "my-shot-h3-ref-role-001.jpg" },
        { name: "金水河码头", kind: "scene", imageName: "my-shot-h3-ref-scene-001.jpg" },
      ],
    });
    const nodes = result.ui.nodes as Array<{ id: number; type: string; mode?: number; widgets_values?: unknown[] }>;
    const types = nodes.map((node) => node.type);
    expect(types).toContain("MiniMaxH3ReferenceToVideo");
    expect(types).not.toContain("LoraLoaderModelOnly");
    const prompt = String(nodes.find((node) => node.id === 14)?.widgets_values?.[0]);
    for (const section of ["subject_definitions:", "summary:", "retention_analysis:", "detailed_description:", "overall_soundscape:", "non_diegetic_music:"]) {
      expect(prompt).toContain(section);
    }
    expect(prompt).toContain("<Subject 1> is 独孤剑尘, whose appearance comes from <Picture 2>");
    const byId = (id: number) => nodes.find((node) => node.id === id);
    expect(byId(9)?.mode).toBe(0);
    expect(byId(110)?.mode).toBe(0);
    expect(byId(111)?.mode).toBe(0);
    expect(byId(110)?.widgets_values?.[0]).toBe("my-shot-h3-ref-role-001.jpg");
    expect(byId(112)?.mode).toBe(4);
    expect(byId(113)?.mode).toBe(4);
    expect(String(byId(4)?.widgets_values?.[0])).toBe("video/漫影/chapter-001/sb-chapter-001-001/ref-ambient");
    expect(result.name).toBe("MY-单镜视频Ref2VA · 第一章 雨夜 · S01");
  });

  it("keeps the conditioning/latent/clip wiring intact (09-14 实弹发现的连线断流回归锁)", () => {
    const result = buildShotH3RefWorkflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", refs: [] });
    const nodes = result.ui.nodes as Array<{
      id: number;
      type: string;
      inputs?: Array<{ name: string; link: number | null }>;
    }>;
    const inputLink = (id: number, name: string) =>
      nodes.find((node) => node.id === id)?.inputs?.find((input) => input.name === name)?.link;
    expect(inputLink(33, "conditioning")).not.toBeNull();
    expect(inputLink(26, "latent_image")).not.toBeNull();
    for (const name of ["clip", "vae", "prompt", "width", "height", "length", "ref_images.ref_image_0"]) {
      expect(inputLink(16, name)).not.toBeNull();
    }
  });
});

describe("voiceMood 音色锚透传 (10-11 D1,主会话已授权最小透传)", () => {
  it.each([
    ["I2V", buildShotH3Workflow],
    ["Ref2VA", (input: Parameters<typeof buildShotH3Workflow>[0]) => buildShotH3RefWorkflow({ ...input, refs: [] })],
  ] as const)("%s 透传 voiceMood 到 prompt says 行;缺省无锚", (_name, build) => {
    const shot = makeShot({ lines: "甲：先走。" });
    const withMood = build({ shot, chapterId: "chapter-001", chapterLabel: "第一章", policy: "full", voiceMood: "克制" });
    expect(String(nodeWidgets(withMood.ui, 14)[0])).toContain("says in a 克制 tone");
    const noMood = build({ shot, chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" });
    expect(String(nodeWidgets(noMood.ui, 14)[0])).not.toContain("says in a");
  });
});

describe("文案逐字自检门接线 (参考_文案逐字自检门.md §一,10-01-a7)", () => {
  const linedShot = () => makeShot({ lines: "甲：先走。\n旁白：雨声盖过脚步。", index: 3 });

  it("full 档天然逐字:I2V 与 Ref2VA 组装均过门不误拦", () => {
    expect(() => buildShotH3Workflow({ shot: linedShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" })).not.toThrow();
    expect(() => buildShotH3RefWorkflow({ shot: linedShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "full", refs: [] })).not.toThrow();
  });

  it("ambient/bare 档台词走 TTS 线不进 prompt,清单为空不拦", () => {
    expect(() => buildShotH3Workflow({ shot: linedShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "ambient" })).not.toThrow();
    expect(() => buildShotH3Workflow({ shot: linedShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "bare" })).not.toThrow();
  });

  it("缺席即阻断派发:抛大白话中文错误指名缺哪几条(模拟改写环节吞词)", async () => {
    // 模拟未来 LLM 改写链把台词吞掉:builder 返回的 prompt 缺计划台词
    vi.resetModules();
    vi.doMock("./h3-shot-prompt", async (importOriginal) => {
      const actual = await importOriginal<typeof import("./h3-shot-prompt")>();
      return {
        ...actual,
        buildShotH3Prompt: () => ({ prompt: "integrated_multimodal_description: 场景描述(台词被改写环节吞掉)", seconds: 5, lengthFrames: 124 }),
        buildShotH3RefPrompt: () => ({ prompt: "detailed_description: [Shot 1] 场景描述(台词被改写环节吞掉)", seconds: 5, lengthFrames: 124 }),
      };
    });
    try {
      const { buildShotH3Workflow: buildMocked, buildShotH3RefWorkflow: buildRefMocked } = await import("./h3-shot-video-workflow");
      const input = { shot: linedShot(), chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" as const };
      // 10-11 口径:计划清单=角色行 only(旁白行归外挂 TTS 不入清单),缺席指名只含角色行
      expect(() => buildMocked(input)).toThrow(/文案逐字自检未通过.*S03.*「先走。」/);
      expect(() => buildMocked(input)).not.toThrow(/雨声盖过脚步/);
      expect(() => buildRefMocked({ ...input, refs: [] })).toThrow(/文案逐字自检未通过/);
    } finally {
      vi.doUnmock("./h3-shot-prompt");
    }
  });
});

describe("Windows FastH3 主线通道(10-27 windows-fasth3-mainline W10 配方化)", () => {
  it("缺省走 i2v-31 模板对(1114 换装后:lcm/CLIPLoader+awq 在场,FastH3 件不在)", () => {
    const result = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(DEFAULT_H3_RECIPE_ID).toBe("my-h3-i2v-31");
    expect(result.apiGraph["29"].inputs.sampler_name).toBe("lcm");
    expect(result.apiGraph["21"].class_type).toBe("CLIPLoader");
    expect(result.apiGraph["43"].class_type).toBe("SolAttnPatch");
  });

  it("recipeId=my-fasth3-i2v-27 选 FastH3 模板对:换芯件在场+旧线退役件零回潮", () => {
    const result = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", recipeId: "my-fasth3-i2v-27" });
    expect(Object.keys(result.apiGraph)).toHaveLength(23);
    expect(result.apiGraph["29"].inputs.sampler_name).toBe("res_multistep");
    expect(result.apiGraph["21"].class_type).toBe("CLIPLoader");
    expect(result.apiGraph["21"].inputs.clip_name).toBe("qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors");
    expect(result.apiGraph["40"].inputs.attention).toBe("comfy kitchen attention");
    expect(result.apiGraph["43"].class_type).toBe("BlockSparseAttention");
    expect(result.apiGraph["43"].inputs).toMatchObject({ selection: "vsa", "selection.keep_percent": 10 });
    for (const retired of ["3", "17", "41", "48"]) {
      expect(result.apiGraph[retired]).toBeUndefined();
    }
  });

  it("FastH3 锚注入与旧线同构:提示词/秒/前缀/首帧/MyShot/宽高档位直填全在位", () => {
    const result = buildShotH3ApiWorkflow({
      shot: makeShot(),
      chapterId: "chapter-001",
      chapterLabel: "第一章 雨夜",
      originProjectId: "project-a",
      firstFrameB64: "aGVsbG8=",
      recipeId: "my-fasth3-i2v-27",
    });
    expect(String(result.apiGraph["14"].inputs.value)).toContain("integrated_multimodal_description:");
    expect(result.apiGraph["20"].inputs.value).toBe(124 / 24);
    expect(result.apiGraph["4"].inputs.filename_prefix).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient");
    expect(result.apiGraph["9"].inputs.image).toBe("my-shot-h3-sb-chapter-001-001.jpg");
    expect(result.images).toEqual([{ key: "9.image", name: "my-shot-h3-sb-chapter-001-001.jpg", b64: "aGVsbG8=" }]);
    expect(result.apiGraph["100"].inputs).toMatchObject({
      shot_id: "sb-chapter-001-001", label: "S01", description: "雨夜中的石桥", media_status: "图✓", video: ["4", 0],
    });
    // 缺省 960p 档直填 16.width/height(覆盖出厂 ResolutionSelector link,N11 同款)
    expect(result.apiGraph["16"].inputs.width).toBe(1344);
    expect(result.apiGraph["16"].inputs.height).toBe(768);
    const low = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", recipeId: "my-fasth3-i2v-27", resolutionTier: "480p" });
    expect(low.apiGraph["16"].inputs.width).toBe(608);
    expect(low.apiGraph["16"].inputs.height).toBe(352);
  });

  it("uiWorkflow 附件=FastH3 画布档(回收链 extraPngInfo 与实际派发图同源)", () => {
    const result = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", originProjectId: "project-a", recipeId: "my-fasth3-i2v-27" });
    const nodes = result.uiWorkflow.nodes as Array<{ id: number; type: string; properties?: Record<string, unknown>; widgets_values?: unknown[]; inputs?: Array<{ name?: string }> }>;
    const types = nodes.map((node) => node.type);
    expect(types).toContain("BlockSparseAttention");
    expect(types).not.toContain("SolAttnPatch");
    expect(types).not.toContain("ModelPreviewOverrideKJ");
    expect(nodes).toHaveLength(27); // 4 说明 Note 保留(UI 专属,API 化跳过)
    // 组装时补的 SaveVideo→MyShot 回收连线在画布附件里同源在场
    const anchor = nodes.find((node) => node.id === 100);
    expect(anchor?.inputs?.[0]?.name).toBe("video");
    expect(anchor?.properties).toMatchObject({ myOriginProjectId: "project-a" });
  });

  it("未知 recipeId 抛大白话(禁静默回缺省模板)", () => {
    expect(() => buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", recipeId: "my-fasth3-t2v-26" }))
      .toThrow(/未知 H3 工作流配方:my-fasth3-t2v-26/);
  });

  it("注册表↔bundle 模板对一致性:凡带 apiTemplate 的注册条目都可派发,反之不虚挂(§14.1.4 起 multiseg 走专用组装器,并入统一可派发集)", () => {
    const dispatchable = new Set(h3BatchDispatchableRecipeIds());
    for (const recipe of H3_WORKFLOW_RECIPES) {
      if (recipe.apiTemplate) expect(dispatchable.has(recipe.id), recipe.id).toBe(true);
    }
    expect(dispatchable.has("my-h3-i2v-31")).toBe(true);
    expect(dispatchable.has("my-fasth3-i2v-27")).toBe(true);
    expect(dispatchable.has("my-h3-multiseg")).toBe(true); // 分段组装器件(不在 i2v 模板对表,经 ForRecipe 分派)
    // 模板对表自身不虚挂:i2v 族 pair id 恒在注册表在册
    for (const id of h3ApiTemplateRecipeIds()) {
      expect(H3_WORKFLOW_RECIPES.some((recipe) => recipe.id === id), id).toBe(true);
    }
  });

  it("fasth3-shot-template.api.json 静态契约:锚与生成链在位(与后端接线契约测试同口径)", () => {
    expect(Object.keys(fasth3Api)).toHaveLength(23);
    expect(fasth3Api["16"].inputs.prompt).toEqual(["14", 0]);
    expect(fasth3Api["16"].inputs.first_frame).toEqual(["9", 0]);
    expect(fasth3Api["16"].inputs.length).toEqual(["23", 1]);
    expect(fasth3Api["100"].inputs.video).toEqual(["4", 0]);
  });
});

// ── Pika ref2va 主力线(1101;my-pika-ref2v-20 专用组装器)────────────────────

describe("Windows Pika ref2va 主力线通道(1101)", () => {
  it("分派器走 r2v 通道:Pika 契约件在场+参考槽注入+六段式提示词", () => {
    const result = buildShotH3ApiWorkflowForRecipe("my-pika-ref2v-20", {
      shot: makeShot(),
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      firstFrameB64: "aGVsbG8=",
      refs: [
        { name: "林昭", kind: "character", imageName: "char-linzhao.png" },
        { name: "石桥", kind: "scene", imageName: "scene-bridge.png" },
      ],
    } as never);
    expect(result.apiGraph["16"].class_type).toBe("MiniMaxH3ReferenceToVideo");
    expect(String(result.apiGraph["14"].inputs.value)).toContain("subject_definitions:");
    expect(result.apiGraph["16"].inputs).toMatchObject({
      "ref_images.ref_image_0": ["9", 0],
      "ref_images.ref_image_1": ["110", 0],
    });
    expect(result.apiGraph["110"].inputs.image).toBe("char-linzhao.png");
    expect(result.apiGraph["111"].inputs.image).toBe("scene-bridge.png");
    expect(result.images).toEqual([{ key: "9.image", name: expect.any(String), b64: "aGVsbG8=" }]);
  });

  it("零 refs:Pika 契约件只挂 ref_image_0(分镜帧)且六段式有缺省 Subject", () => {
    const result = buildShotH3ApiWorkflowForRecipe("my-pika-ref2v-20", {
      shot: makeShot(), chapterId: "c", chapterLabel: "章",
    } as never);
    expect(result.apiGraph["16"].inputs["ref_images.ref_image_0"]).toEqual(["9", 0]);
    for (const dead of ["111", "112", "113"]) {
      expect(result.apiGraph[dead]).toBeUndefined();
    }
    expect(String(result.apiGraph["14"].inputs.value)).toContain("subject_definitions:");
  });

  it("静态契约:Pika ref2va API 件 20 节点+ReferenceToVideo+五槽+audio_vae 接 ReferenceToVideo", () => {
    const result = buildShotH3ApiWorkflowForRecipe("my-pika-ref2v-20", { shot: makeShot(), chapterId: "c", chapterLabel: "章" } as never);
    expect(Object.keys(result.apiGraph)).toHaveLength(20);
    expect(result.apiGraph["16"].inputs["audio_vae"]).toEqual(["120", 0]);
    expect(result.apiGraph["121"].inputs.vae).toEqual(["120", 0]);
    expect(result.apiGraph["127"].inputs.unet_name).toBe("Cobijada_H3_Hybrid_Uncensored_pruned_hybrid_int8_convrot_pruned.safetensors"); // 1105 换芯:ref2va 底模同迁 Cobijada(与 backend 三处 contract 同口径)
    expect(result.apiGraph["145"].inputs.lora_name).toBe("pika_h3_flex_ref2va_comfy_bf16.safetensors"); // ref2va 母体顶层平铺,LoRA=145(≠fl2va 子图 134)
  });

  it("recipe my-pika-ref2v-20 在册(1101 实弹 173.9s 后升 ready;inputMode=r2v)", () => {
    const recipe = H3_WORKFLOW_RECIPES.find((item) => item.id === "my-pika-ref2v-20");
    expect(recipe).toMatchObject({ inputMode: "r2v", status: "ready" });
    expect(h3BatchDispatchableRecipeIds()).toContain("my-pika-ref2v-20");
    expect(batchDispatchableH3Recipes().some((item) => item.id === "my-pika-ref2v-20")).toBe(true);
  });
});

// ── multiseg 适配(PRD 10-27 §14.1;my-h3-multiseg needs-adaptation→ready)──────────────────────

describe("h3-multiseg-template.api.json 契约(PRD §14.1.2;1123 起唯一真源=multiseg_inline_facerefine_build_1118.py 烙入制,1027 preset 已废)", () => {
  it("API 节点数=67(1123 D1=A′:61+一采正典臂 1041-1046;remux 5030/5031 已剔;PRD 写 69 为笔误,以 63-2+6=67 为准)", () => {
    expect(Object.keys(multisegApi)).toHaveLength(67);
    expect(Object.keys(multisegApi).map(Number).sort((a, b) => a - b)).toEqual([2, 4, 6, 7, 9, 13, 21, 25, 34, 36, 41, 100, 101, 102, 103, 800, 1021, 1033, 1041, 1042, 1043, 1044, 1045, 1046, 1065, 1066, 3001, 3002, 3003, 3011, 3021, 3022, 3030, 3031, 3040, 3041, 3042, 3043, 3044, 3051, 3052, 3053, 4001, 4002, 4100, 5002, 5006, 5011, 5012, 5013, 5014, 5015, 5016, 5017, 5018, 5019, 5020, 5021, 5022, 5023, 5024, 5025, 5100, 5109, 5110, 5111, 5113]);
    expect("5030" in multisegApi).toBe(false);
    expect("5031" in multisegApi).toBe(false); // 1123 #8:4002 已改吃 3053,remux 对纯孤立→生成器剔除
  });
  it("1123 R1/D18-A 修脸命名:两态 4100 前缀第 5 段=纯 policy(关)/policy+_修脸(开),与 my_shot.py 生产校验一致", () => {
    const input = { shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a" };
    const base = buildShotH3MultisegApiWorkflow(input);
    expect(base.apiGraph["1065"].inputs.value).toBe(false);
    // D3 两态各一条:基态终档=已注入的镜号前缀(无中文后缀)
    expect(base.apiGraph["4100"].inputs.filename_prefix).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient");
    expect(String(base.apiGraph["4100"].inputs.filename_prefix)).not.toContain("_修脸");
    expect(String(base.apiGraph["4100"].inputs.filename_prefix).split("/")[4]).toBe("ambient");
    const refined = buildShotH3MultisegApiWorkflow({ ...input, faceRefine: true });
    expect(refined.apiGraph["1065"].inputs.value).toBe(true);
    expect(String(refined.apiGraph["4100"].inputs.filename_prefix)).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient_修脸");
    // K1 用户裁定(1123):_修脸 必须保留;D18-A=唯一合法中文尾段,my_shot.py 校验前剥离
    // 运行时零拒绝(safeSegment 只管 projectId/chapterId;K1 核查毕)
    expect(String(refined.apiGraph["4100"].inputs.filename_prefix).split("/")[4]).toBe("ambient_修脸");
    expect(String(refined.apiGraph["4100"].inputs.filename_prefix).endsWith("/ambient_修脸")).toBe(true);
  });
  it("1124 S5:有对白镜头(policy=full)两态——4100 第 5 段 关=full / 开=full_修脸(full 才触发 h3-baked,是 R1 真正影响台词的那条路)", () => {
    const input = { shot: makeShot({ lines: "甲：先走。", index: 3 }), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a", policy: "full" as const };
    const base = buildShotH3MultisegApiWorkflow(input);
    expect(base.report.policy).toBe("full");
    expect(base.apiGraph["1065"].inputs.value).toBe(false);
    expect(String(base.apiGraph["4100"].inputs.filename_prefix).split("/")).toHaveLength(5);
    expect(String(base.apiGraph["4100"].inputs.filename_prefix).split("/")[4]).toBe("full"); // 回收侧按 policy==="full" 判 h3-baked:第 5 段必须是裸的 full
    const refined = buildShotH3MultisegApiWorkflow({ ...input, faceRefine: true });
    expect(refined.apiGraph["1065"].inputs.value).toBe(true);
    expect(String(refined.apiGraph["4100"].inputs.filename_prefix)).toBe("video/漫影/chapter-001/sb-chapter-001-001/full_修脸");
    expect(String(refined.apiGraph["4100"].inputs.filename_prefix).split("/")[4]).toBe("full_修脸"); // my_shot.py 校验前剥离 _修脸 → 干净的 full + faceRefined
  });

  it("1123 二采正典簇在位(用户裁定:一采二采三采恒走):taomate 臂+1440×832+latent 升维链+3043 吃 3003", () => {
    expect(multisegApi["1021"].inputs).toMatchObject({ lora_name: "taomate_h3_3step.safetensors", strength_model: 0.7, model: ["1066", 0] });
    expect(multisegApi["3031"].inputs).toMatchObject({ width: 1440, height: 832, length: 56 });
    expect(multisegApi["3043"].inputs.latent_image).toEqual(["3003", 0]);
    expect(multisegApi["3053"].class_type).toBe("CreateVideo");
  });
  it("1122 三采后修脸(用户裁定,与画布同语义):5002←4002/5100.on_false←4002/4002←3053 链+模型原生4×", () => {
    expect(multisegApi["5002"].inputs.video).toEqual(["4002", 0]);
    expect(multisegApi["5100"].inputs.on_false).toEqual(["4002", 0]);
    expect(multisegApi["4002"].inputs).toMatchObject({
      model: ["4001", 0], video: ["3053", 0], scale: 2.667,
      decoder: "flashdecoder", kernels: "fast", kv_offload: false,
    });
    expect(multisegApi["4001"].inputs.transformer).toBe("transformer_int8_convrot.safetensors");
    expect(multisegApi["800"].inputs.clip_name).toBe("clip_vision_g.safetensors");
  });

  it("1119 双档移植对齐(67 节点画布态的 API 面):5111 默认 False/5100.on_true←5113/5113 出口极性/全图零悬空引用", () => {
    // 双档出厂态:1065/5111 双 False(远景=默认修脸档,非法态由发车器 inject_switches 拒)
    expect(multisegApi["1065"].inputs.value).toBe(false);
    expect(multisegApi["5111"].class_type).toBe("PrimitiveBoolean");
    expect(multisegApi["5111"].inputs.value).toBe(false);
    // 投切极性:5113 真=5025 高清/假=5023 远景;5100.on_true 1119 改接 5113
    expect(multisegApi["5113"].inputs).toMatchObject({
      switch: ["5111", 0], on_false: ["5023", 0], on_true: ["5025", 0],
    });
    expect(multisegApi["5100"].inputs.on_true).toEqual(["5113", 0]);
    // VOSR2 尾档+复制对同构(5024 无 masks 注入=face_only 贴回)
    expect(multisegApi["5110"].inputs).toMatchObject({ model: ["5109", 0], image: ["5021", 0], seed: 300831622214023 });
    expect(multisegApi["5024"].inputs).toMatchObject({ base_images: ["5002", 0], refined_crops: ["5110", 0], transform: ["5011", 1] });
    expect("masks" in multisegApi["5024"].inputs).toBe(false);
    // multiseg 组装器不摘臂(整图直投),全图零悬空引用=等价引擎 validate_inputs 的组装期前置断点
    expect(() => assertNoDanglingRefs(multisegApi, "multiseg API 模板")).not.toThrow();
  });

  it("锚断言全中(§14.1.2 ②:与 1025 multiseg 实弹手写 API 图逐键同形)", () => {
    expect(multisegApi["100"].class_type).toBe("H3Parameter");
    expect(multisegApi["100"].inputs.long_prompt).toEqual(expect.any(String));
    expect(multisegApi["100"].inputs.width).toBe(960);
    expect(multisegApi["100"].inputs.height).toBe(544);
    expect(multisegApi["100"].inputs.clip_tag).toBe("段1");
    expect(multisegApi["100"].inputs.fps).toBe(24);
    expect(multisegApi["4"].inputs.filename_prefix).toBe("video/漫影/chapter-001/shot-001/ambient");
    expect(String(multisegApi["4"].inputs.filename_prefix).split("/")).toHaveLength(5);
    expect(multisegApi["9"].class_type).toBe("LoadImage");
    expect(multisegApi["9"].inputs.image).toEqual(expect.any(String));
    expect(multisegApi["103"].class_type).toBe("MyShot");
    expect(multisegApi["103"].inputs.video).toEqual(["4100", 0]); // 1123 #1:MyShot 锚终档(与三采 3061←4003 同语义),不再记一采片
    for (const key of ["shot_id", "label", "description", "media_status"]) {
      expect(key in multisegApi["103"].inputs).toBe(true);
    }
    expect(multisegApi["101"].class_type).toBe("H3AutoContextSampler");
    expect(multisegApi["101"].inputs.first_frame).toEqual(["9", 0]);
    expect(multisegApi["101"].inputs.parameter).toEqual(["100", 0]);
  });

  it("1123 D1=A′ 一采正典臂烙入(画布 1115 臂同构):41/5006←1066、101 三口外接 1044/1045/1046、lcm+σshift[6,3]", () => {
    // 模型链:34→1066→{41,1021,5006};一采臂 41→1041 sol-attn→1042 ChunkFFN→1043 kitchen→1044 σshift→101
    expect(multisegApi["41"].inputs).toMatchObject({ model: ["1066", 0] });
    expect(multisegApi["5006"].inputs).toMatchObject({ model: ["1066", 0] });
    expect(multisegApi["101"].inputs.model).toEqual(["1044", 0]);
    expect(multisegApi["101"].inputs.sampler).toEqual(["1046", 0]); // 动态口真名 sampler(object_info optional 单键)
    expect(multisegApi["101"].inputs.sigmas).toEqual(["1045", 0]);  // 动态口真名 sigmas
    // 六节点逐值(画布逐值真源)
    expect(multisegApi["1046"].inputs).toEqual({ sampler_name: "lcm" }); // Pika 必须 lcm=全库正典
    expect(multisegApi["1044"].inputs).toMatchObject({ model: ["1043", 0], shift_video: 6, shift_audio: 3 });
    expect(multisegApi["1045"].inputs).toMatchObject({ model: ["1044", 0], scheduler: "simple", steps: 8, denoise: 1.0 });
    expect(multisegApi["1043"].inputs).toMatchObject({ model: ["1042", 0], attention: "comfy kitchen attention" });
    expect(multisegApi["1042"].inputs).toMatchObject({ model: ["1041", 0], chunks: 2, seq_threshold: 4096 });
    expect(multisegApi["1041"].inputs).toMatchObject({ model: ["41", 0], selection: "sol-attn", "selection.tau": 1.3 });
    // D4:5012.length=模板连线 frame_count(槽6),组装器不再覆写
    expect(multisegApi["5012"].inputs.length).toEqual(["5011", 6]);
  });

  it("记账界面图 h3-multiseg-template.json 与 API 模板同源(1123 D17):App 专用两针出厂旁路、各口接到正确的来源节点", () => {
    const nodes = multisegTemplate.nodes;
    const links = multisegTemplate.links;
    const byId = (id: number) => nodes.find((node) => node.id === id)!;
    const byLink = (linkId: number) => links.find((link) => link[0] === linkId)!;
    const sourceOf = (id: number, inputName: string) => {
      const linkId = byId(id).inputs?.find((input) => input.name === inputName)?.link;
      return linkId == null ? null : byLink(linkId)[1];
    };
    const uiEdges = new Set(links.map((link) => `${link[1]}>${link[3]}>${byId(link[3]).inputs?.[link[4]]?.name}`));

    // 规模:不再是 14 节点的一采时代小图。节点集合 = API 模板节点 + 画布件自有的三件
    // (两处中间档存盘 #3071/#4003 与说明卡 #9999,App 发车不执行)
    expect(nodes.map((node) => node.id).sort((a, b) => a - b)).toEqual(
      [...new Set([...Object.keys(multisegApi).map(Number), 3071, 4003, 9999])].sort((a, b) => a - b),
    );
    for (const [id, node] of Object.entries(multisegApi)) {
      expect(byId(Number(id))?.type, `界面图缺节点 #${id}`).toBe(node.class_type);
    }
    // App 专用两针:出厂旁路(画布直开不执行占位首帧/收件箱锚),组装器填参数的位保持原样
    expect(byId(9).type).toBe("LoadImage");
    expect(byId(9).mode).toBe(4);
    expect(byId(9).widgets_values?.[0]).toBe(multisegApi["9"].inputs.image);
    expect(byId(103).type).toBe("MyShot");
    expect(byId(103).mode).toBe(4);
    expect(byId(103).widgets_values).toEqual([multisegApi["103"].inputs.shot_id, multisegApi["103"].inputs.label, multisegApi["103"].inputs.description, multisegApi["103"].inputs.media_status]);
    expect(byId(100).widgets_values?.[6]).toBe(960);
    expect(byId(100).widgets_values?.[9]).toBe(24);
    // 各口接到正确的来源节点(按来源节点号断言,不钉连线号——连线号随画布件重生成会变)
    expect(sourceOf(101, "first_frame")).toBe(9);            // 首帧 ← App 首帧图
    expect(sourceOf(5012, "ref_images.ref_image_0")).toBe(9); // 修脸参考图 ← 同一张首帧
    expect(sourceOf(103, "video")).toBe(4100);                // 收件箱记账 ← 终档存盘(R1:不是一采 #4)
    expect(sourceOf(5011, "identity_clip_vision")).toBe(800);  // 人脸参考视觉编码器 ← App 专用 #800
    // 同源:API 模板的每条连线在界面图里都存在
    for (const [id, node] of Object.entries(multisegApi)) {
      for (const [name, value] of Object.entries(node.inputs)) {
        if (Array.isArray(value)) {
          expect(uiEdges.has(`${value[0]}>${id}>${name}`), `界面图缺连线 #${value[0]} → #${id}.${name}`).toBe(true);
        }
      }
    }
    // 结构:连线三处挂接一致(连线表 ↔ 目标 inputs[].link ↔ 源 outputs[].links),连线号唯一、无孤儿引用
    const find = (id: number) => nodes.find((node) => node.id === id);
    const outputsOf = (node: UiNode) => (node as unknown as { outputs?: Array<{ links?: Array<number | null> }> }).outputs ?? [];
    const linkIds = links.map((link) => link[0]);
    expect(new Set(linkIds).size).toBe(links.length);
    expect(multisegTemplateJson.last_link_id).toBe(Math.max(...linkIds));
    expect(multisegTemplateJson.last_node_id).toBe(Math.max(...nodes.map((node) => node.id)));
    for (const link of links) {
      expect(find(link[1]), `link${link[0]} 源节点 #${link[1]} 不存在`).toBeDefined();
      expect(find(link[3]), `link${link[0]} 目标节点 #${link[3]} 不存在`).toBeDefined();
      expect(find(link[3])?.inputs?.[link[4]]?.link, `link${link[0]} 目标槽位号与 inputs[].link 不一致`).toBe(link[0]);
      expect(outputsOf(find(link[1])!)[link[2]]?.links ?? [], `link${link[0]} 源输出口未登记`).toContain(link[0]);
    }
    for (const node of nodes) {
      for (const input of node.inputs ?? []) {
        const linkId = input.link;
        if (linkId != null) expect(byLink(linkId), `#${node.id}.${input.name} 引用了不存在的连线 ${linkId}`).toBeDefined();
      }
      for (const output of outputsOf(node)) {
        for (const linkId of output.links ?? []) {
          if (linkId == null) continue;
          expect(linkIds.includes(linkId), `#${node.id} 输出口登记了不存在的连线 ${linkId}`).toBe(true);
        }
      }
    }
  });

  it("记账界面图 = 画布件原件 + App 专用三节点(1123 D17;画布件改了而界面图没跟上=本用例红)", () => {
    const nodes = multisegTemplate.nodes;
    const byId = (id: number) => nodes.find((node) => node.id === id)!;
    const canvasNodes = multisegCanvas.nodes;
    const canvasById = new Map(canvasNodes.map((node) => [node.id, node]));
    // 节点集合:界面图 − 画布件 = 恰好 App 专用三节点
    expect(nodes.map((node) => node.id).filter((id) => !canvasById.has(id)).sort((a, b) => a - b)).toEqual([9, 103, 800]);
    // 画布件每个节点:类型/模式/坐标原样;控件值除「取执行图值」的对齐位外逐一相同
    for (const canvasNode of canvasNodes) {
      const uiNode = byId(canvasNode.id);
      expect(uiNode.type, `#${canvasNode.id} 类型`).toBe(canvasNode.type);
      expect(uiNode.mode ?? 0, `#${canvasNode.id} 模式`).toBe(canvasNode.mode ?? 0);
      expect(uiNode.pos, `#${canvasNode.id} 坐标`).toEqual(canvasNode.pos);
      const aligned = MULTISEG_UI_API_ALIGNED[canvasNode.id] ?? {};
      if (!Array.isArray(canvasNode.widgets_values)) {
        // 无控件节点(如 #5002 GetVideoComponents):画布件没有该字段,界面图也不得有
        expect(uiNode.widgets_values, `#${canvasNode.id} 不应有控件值`).toBe(canvasNode.widgets_values);
        continue;
      }
      const expected = canvasNode.widgets_values.map((value, index) => (index in aligned ? multisegApi[String(canvasNode.id)].inputs[aligned[index]] : value));
      expect(uiNode.widgets_values, `#${canvasNode.id} 控件值(对齐位取执行图值)`).toEqual(expected);
    }
    // 对齐位上画布件确与执行图不同——哪天画布件对齐了执行图,该条就该从两张表里删掉
    for (const [id, positions] of Object.entries(MULTISEG_UI_API_ALIGNED)) {
      for (const [index, key] of Object.entries(positions)) {
        expect(canvasById.get(Number(id))?.widgets_values?.[Number(index)], `#${id}[${index}] 画布件应与执行图不同`).not.toEqual(multisegApi[id].inputs[key]);
      }
    }
    // 1123 D17 探针实证的坑:前端给 seed 控件自动配「固定/随机」下拉并一并序列化,控件值表里
    // seed 后必须跟一项 "fixed"(同画布 #4002/#5110 同例);漏了=加载后其后全部错位一格
    expect(byId(101).widgets_values?.slice(0, 3)).toEqual([0.0, 42, "fixed"]);
    expect(byId(101).widgets_values).toHaveLength(11);
    // 画布件原有连线逐条不变(含槽位号)
    const uiLinks = new Map(multisegTemplate.links.map((link) => [link[0], link]));
    for (const link of multisegCanvas.links) expect(uiLinks.get(link[0]), `画布件 link${link[0]} 被改动`).toEqual(link);
    // 输入口:只许多出追加在末尾的可选口(前面口的槽位号不动)
    for (const [id, appended] of [[101, "first_frame"], [5011, "identity_clip_vision"]] as const) {
      const canvasInputs = canvasById.get(id)!.inputs ?? [];
      const uiInputs = byId(id).inputs ?? [];
      expect(uiInputs.map((input) => input.name), `#${id} 输入口序`).toEqual([...canvasInputs.map((input) => input.name), appended]);
    }
    // 组框:与画布件逐一相同,只有「终档组」为罩住 #103 而加宽(位置/高度/标题不动)
    type UiGroup = { id: number; title?: string; bounding: number[] };
    const canvasGroups = new Map((multisegCanvasJson as unknown as { groups?: UiGroup[] }).groups?.map((group) => [group.id, group]));
    for (const group of (multisegTemplateJson as unknown as { groups?: UiGroup[] }).groups ?? []) {
      const canvasGroup = canvasGroups.get(group.id);
      expect(canvasGroup, `组框 ${group.id} 应来自画布件`).toBeDefined();
      expect({ ...group, bounding: undefined }, `组框 ${group.id} 除宽度外应与画布件相同`).toEqual({ ...canvasGroup, bounding: undefined });
      const [x, y, width, height] = group.bounding;
      const [canvasX, canvasY, canvasWidth, canvasHeight] = canvasGroup!.bounding;
      expect([x, y, height], `组框 ${group.id} 位置与高度`).toEqual([canvasX, canvasY, canvasHeight]);
      if (group.id === 17) expect(width, "终档组应已加宽罩住 #103").toBeGreaterThan(canvasWidth);
      else expect(width, `组框 ${group.id} 宽度`).toBe(canvasWidth);
    }
    // 布局契约(画布件生成器同款「零左向线」,1124 视觉复检后补):四条 App 专用连线恒向右——
    // 来源节点整个在目标节点左侧。首版 #800 落在 #5011 右侧、#103 落在 #4100 左侧,线上成了回折的左向线
    const rightEdge = (id: number) => byId(id).pos![0] + byId(id).size![0];
    for (const [source, target] of [[9, 101], [9, 5012], [4100, 103], [800, 5011]] as const) {
      expect(rightEdge(source), `#${source}→#${target} 须向右(来源右缘 < 目标左缘)`).toBeLessThan(byId(target).pos![0]);
    }
    // 每个 App 专用节点都在某个组框内,且不压组框标题带(上缘留 40)
    const uiGroups = (multisegTemplateJson as unknown as { groups?: UiGroup[] }).groups ?? [];
    for (const id of [9, 103, 800]) {
      const [x, y] = byId(id).pos!;
      const [width, height] = byId(id).size!;
      const inside = uiGroups.some((group) => { const [gx, gy, gw, gh] = group.bounding; return gx <= x && x + width <= gx + gw && gy + 40 <= y && y + height <= gy + gh; });
      expect(inside, `#${id} 须在组框内且不压标题带`).toBe(true);
    }
  });

  it("组装后的记账图:收件箱锚与首帧图被激活,锚接到终档存盘(1123 D17)", () => {
    const result = buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a" });
    const ui = result.uiWorkflow as unknown as { nodes: UiNode[]; links: UiLink[] };
    const anchor = ui.nodes.find((node) => node.id === 103)!;
    expect(anchor.mode).toBe(0);
    const videoLink = anchor.inputs?.find((input) => input.name === "video")?.link;
    expect(ui.links.find((link) => link[0] === videoLink)?.[1]).toBe(4100);
    expect(ui.nodes.find((node) => node.id === 9)?.mode).toBe(0);
  });
});

describe("buildShotH3MultisegApiWorkflow(PRD §14.1.4,一份组装产两形态)", () => {
  it("apiGraph 直填:100.long_prompt 逐字/宽高 960×544 原厂/9.image 派生名/4 五段前缀/103 MyShot 四字段+video 直连", () => {
    const result = buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a" });
    expect(result.apiGraph["100"].class_type).toBe("H3Parameter");
    expect(String(result.apiGraph["100"].inputs.long_prompt)).toContain("段1:");
    expect(String(result.apiGraph["100"].inputs.long_prompt)).toContain("[Shot 1] 雨夜中的石桥");
    expect(String(result.apiGraph["100"].inputs.long_prompt)).toContain("overall_soundscape:");
    expect(result.apiGraph["100"].inputs.width).toBe(960);
    expect(result.apiGraph["100"].inputs.height).toBe(544);
    expect(result.apiGraph["9"].inputs.image).toBe("my-shot-h3-sb-chapter-001-001.jpg");
    expect(result.apiGraph["4"].inputs.filename_prefix).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient-p1"); // D3:一采预览 -p1
    expect(String(result.apiGraph["4"].inputs.filename_prefix).split("/")).toHaveLength(5);
    expect(result.apiGraph["4100"].inputs.filename_prefix).toBe("video/漫影/chapter-001/sb-chapter-001-001/ambient"); // R1:第5段=纯 policy(终档=记账件)
    expect(result.apiGraph["103"].inputs).toMatchObject({
      shot_id: "sb-chapter-001-001",
      label: "S01",
      description: "雨夜中的石桥",
      media_status: "图✓",
      video: ["4100", 0], // 1123 #1:台账锚终档
    });
    // D4:5012.length 保持模板连线(frame_count 实测帧数),组装器覆写已删;3031 仍随车覆写总帧数(画布无出口)
    expect(result.apiGraph["5012"].inputs.length).toEqual(["5011", 6]);
    expect(result.apiGraph["3031"].inputs.length).toBe(result.report.frames);
    // 首帧潜空间锚与参数组连线在 API 图出厂在场(适配针1/针2)
    expect(result.apiGraph["101"].inputs.first_frame).toEqual(["9", 0]);
    expect(result.apiGraph["101"].inputs.parameter).toEqual(["100", 0]);
    // report:总帧=Σ段新增帧,秒=totalSeconds(multiseg 无 seconds 锚,时长在分段文本内)
    expect(result.report.shot).toBe(1);
    expect(result.report.frames).toBe(124); // 5s→单段 17×7+5
    expect(result.report.seconds).toBeCloseTo(124 / 24, 6);
  });

  it("uiWorkflow:103 properties 三键+9/103 激活 mode=0(适配模板出厂旁路,组装时激活)+克隆出厂互不污染", () => {
    const first = buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", originProjectId: "project-a" });
    const nodes = first.uiWorkflow.nodes as Array<{ id: number; type: string; mode?: number; properties?: Record<string, unknown> }>;
    const byId = (id: number) => nodes.find((node) => node.id === id)!;
    expect(byId(9).mode).toBe(0);
    expect(byId(103).mode).toBe(0);
    expect(byId(103).properties).toMatchObject({
      myOriginProjectId: "project-a",
      myPreview: "my-shot-h3-sb-chapter-001-001.jpg",
      myOriginEpisodeId: "c",
    });
    // 两次组装互不污染(克隆出厂)
    const second = buildShotH3MultisegApiWorkflow({ shot: makeShot({ id: "sb-x-2", index: 2, videoDesc: "雪岭孤城" }), chapterId: "c2", chapterLabel: "章" });
    expect(first.apiGraph["103"].inputs.shot_id).toBe("sb-chapter-001-001");
    expect(second.apiGraph["103"].inputs.shot_id).toBe("sb-x-2");
    expect(String(first.apiGraph["100"].inputs.long_prompt)).toContain("雨夜中的石桥");
    expect(String(second.apiGraph["100"].inputs.long_prompt)).toContain("雪岭孤城");
  });

  it("两形态逐位一致(1123 D17):界面图克隆的填参位 = apiGraph(默认态/修脸态各核一遍),出厂模板不被污染", () => {
    // 组装器回写表(节点号, API 输入键, 界面图控件位)——与 h3-shot-video-workflow.ts MULTISEG_UI_MIRROR 同表,
    // 这里独立再写一遍:节点定义或生成器改动致控件位号漂移时,本用例先红
    const MIRROR: Array<[string, string, number]> = [
      ["4", "filename_prefix", 0],    // 一采预览存盘
      ["4100", "filename_prefix", 0], // 终档存盘
      ["3030", "value", 0],           // 二采提示词
      ["3031", "length", 3],          // 二采总帧数
      ["1065", "value", 0],           // 修脸四采总开关
    ];
    const input = { shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章 雨夜", originProjectId: "project-a" };
    for (const faceRefine of [false, true]) {
      const result = buildShotH3MultisegApiWorkflow({ ...input, faceRefine });
      const nodes = result.uiWorkflow.nodes as UiNode[];
      const byId = (id: number) => nodes.find((node) => node.id === id)!;
      const tag = `修脸=${faceRefine}`;
      for (const [id, key, index] of MIRROR) {
        expect(byId(Number(id)).widgets_values?.[index], `#${id}[${index}] vs apiGraph.${key}(${tag})`).toEqual(result.apiGraph[id].inputs[key]);
      }
      // 界面图与 apiGraph 各自直填的位
      expect(byId(100).widgets_values?.[0], tag).toBe(result.apiGraph["100"].inputs.long_prompt);
      expect(byId(100).widgets_values?.[6], tag).toBe(result.apiGraph["100"].inputs.width);
      expect(byId(100).widgets_values?.[7], tag).toBe(result.apiGraph["100"].inputs.height);
      expect(byId(9).widgets_values?.[0], tag).toBe(result.apiGraph["9"].inputs.image);
      expect(byId(103).widgets_values, tag).toEqual([
        result.apiGraph["103"].inputs.shot_id, result.apiGraph["103"].inputs.label,
        result.apiGraph["103"].inputs.description, result.apiGraph["103"].inputs.media_status,
      ]);
      // 修脸态的差异如实落进界面图:终档带 _修脸、总开关为真;默认态都不带
      expect(String(byId(4100).widgets_values?.[0]).endsWith("/ambient_修脸"), tag).toBe(faceRefine);
      expect(byId(1065).widgets_values?.[0], tag).toBe(faceRefine);
    }
    // 出厂模板不被组装污染(深克隆):终档前缀仍是画布件值,双旁路节点仍旁路
    buildShotH3MultisegApiWorkflow(input);
    const shipped = multisegTemplate.nodes;
    expect(shipped.find((node) => node.id === 4100)?.widgets_values?.[0]).toBe(multisegCanvas.nodes.find((node) => node.id === 4100)?.widgets_values?.[0]);
    expect(shipped.find((node) => node.id === 9)?.mode).toBe(4);
    expect(shipped.find((node) => node.id === 103)?.mode).toBe(4);
  });

  it("images 通道:带 b64 恰一项 9.image;无 b64 空数组", () => {
    const withB64 = buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", firstFrameB64: "aGVsbG8=" });
    expect(withB64.images).toEqual([{ key: "9.image", name: "my-shot-h3-sb-chapter-001-001.jpg", b64: "aGVsbG8=" }]);
    const noB64 = buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(noB64.images).toEqual([]);
  });

  it("480p 档拒派(M5:multiseg 恒 960×544 模板原厂,非档位裁剪属画质议题候令)", () => {
    expect(() => buildShotH3MultisegApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章", resolutionTier: "480p" }))
      .toThrow(/my-h3-multiseg 暂只支持 960p/);
  });

  it("文案自检门失败抛大白话(mock 吞词,同 i2v 同门同文案)", async () => {
    vi.resetModules();
    vi.doMock("./h3-shot-prompt", async (importOriginal) => {
      const actual = await importOriginal<typeof import("./h3-shot-prompt")>();
      return {
        ...actual,
        buildShotH3MultisegPrompt: () => ({
          longPrompt: "段1:5.167秒\n[Shot 1] 场景描述(台词被改写环节吞掉)",
          segments: [{ index: 1, frames: 124, secondsText: "5.167", text: "[Shot 1] 场景描述" }],
          totalSeconds: 124 / 24,
          soundscape: "Quiet ambience matching the scene.",
        }),
      };
    });
    try {
      const { buildShotH3MultisegApiWorkflow: buildMocked } = await import("./h3-shot-video-workflow");
      const shot = makeShot({ lines: "甲：先走。", index: 3 });
      expect(() => buildMocked({ shot, chapterId: "chapter-001", chapterLabel: "第一章", policy: "full" })).toThrow(/文案逐字自检未通过.*S03.*「先走。」/);
    } finally {
      vi.doUnmock("./h3-shot-prompt");
    }
  });
});

describe("buildShotH3ApiWorkflowForRecipe 分派三态 + resolveH3ShotTimeoutS 三态(§14.1.4)", () => {
  it("i2v-31→旧路径(与直调 buildShotH3ApiWorkflow 同形);multiseg→分段路径;未知 id 抛错", () => {
    const viaFor = buildShotH3ApiWorkflowForRecipe("my-h3-i2v-31", { shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    const direct = buildShotH3ApiWorkflow({ shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(viaFor.apiGraph).toEqual(direct.apiGraph);
    expect(viaFor.report).toEqual(direct.report);

    const multiseg = buildShotH3ApiWorkflowForRecipe("my-h3-multiseg", { shot: makeShot(), chapterId: "c", chapterLabel: "章" });
    expect(multiseg.apiGraph["100"].class_type).toBe("H3Parameter");

    expect(() => buildShotH3ApiWorkflowForRecipe("my-h3-multiseg-不存在", { shot: makeShot(), chapterId: "c", chapterLabel: "章" }))
      .toThrow(/未知 H3 工作流配方/);
  });

  it("resolveH3ShotTimeoutS:i2v 族=档位表现状不动(480p=900/960p=2700);multiseg=600+ceil(秒)×300 clamp 14400", () => {
    expect(resolveH3ShotTimeoutS("my-h3-i2v-31", 5, "480p")).toBe(900);
    expect(resolveH3ShotTimeoutS("my-h3-i2v-31", 5, "960p")).toBe(2700);
    expect(resolveH3ShotTimeoutS("my-h3-i2v-31", 5)).toBe(2700); // 缺省档=960p
    expect(resolveH3ShotTimeoutS("my-h3-multiseg", 20)).toBe(600 + 20 * 300);
    expect(resolveH3ShotTimeoutS("my-h3-multiseg", 5.2)).toBe(600 + 6 * 300); // ceil 秒
    expect(resolveH3ShotTimeoutS("my-h3-multiseg", 40)).toBe(12600); // 40s 顶≈12600s+冷启余量
    expect(resolveH3ShotTimeoutS("my-h3-multiseg", 60)).toBe(14400); // clamp 上限
    expect(() => resolveH3ShotTimeoutS("no-such-recipe", 5)).toThrow(/未知 H3 工作流配方/);
  });

  it("multiseg 注册表断言(§14.1.6):status=ready+apiTemplate+anchors 全+batchDispatchable 含之", () => {
    const recipe = H3_WORKFLOW_RECIPES.find((item) => item.id === "my-h3-multiseg");
    expect(recipe?.status).toBe("ready");
    expect(recipe?.apiTemplate).toBe("./templates/h3-multiseg-template.api.json");
    expect(recipe?.anchors).toMatchObject({
      prompt: "100.long_prompt",
      firstFrame: "9.image",
      resolution: ["100.width", "100.height"],
      savePrefix: "4.filename_prefix",
      myShot: "103",
    });
    expect(recipe?.anchors?.seconds).toBeUndefined(); // multiseg 无 seconds 锚(时长在分段文本内)
    expect(batchDispatchableH3Recipes().some((item) => item.id === "my-h3-multiseg")).toBe(true);
    // id 唯一不回归
    const ids = H3_WORKFLOW_RECIPES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("注入层硬门(§4.3.1)扩展到 multiseg:recipe 锚字段全部在 multiseg API 图中", () => {
    const recipe = H3_WORKFLOW_RECIPES.find((item) => item.id === "my-h3-multiseg")!;
    const anchors = recipe.anchors!;
    const fields = [anchors.prompt, anchors.firstFrame, anchors.savePrefix, ...(anchors.resolution ?? [])];
    for (const field of fields) {
      expect(field).toBeTruthy();
      const [nodeId, key] = field!.split(".");
      expect(multisegApi[nodeId]?.inputs[key], field).not.toBeUndefined();
    }
    expect(multisegApi[anchors.myShot!].class_type).toBe("MyShot");
  });
});

// ── 1112 recavsr-mainline:三采两段档(AR 阶梯/段A 段B 组装/分派/超时)──────────────────────

import sancaiTemplateJson from "./templates/h3-single-shot-template.json";
import sancaiApiTemplateJson from "./templates/h3-single-shot-template.api.json";
import {
  applySancaiStageBSource,
  assertNoDanglingRefs,
  buildShotH3SancaiApiWorkflow,
  buildShotH3ThreeStageWorkflow,
  computeSancaiResolutionLadder,
  h3BatchDispatchableRecipeIds as sancaiDispatchable,
  parseImageSizeFromB64,
  resolveH3ShotTimeoutS as resolveTimeout,
  resolveSancaiStageTimeoutS,
  sancaiAnnotatedVideoRef,
} from "./h3-shot-video-workflow";

const sancaiApi = sancaiApiTemplateJson as unknown as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const sancaiTemplate = sancaiTemplateJson as { nodes: Array<{ id: number; type: string; mode?: number }> };

/** 最小 PNG 头 b64(仅签名+IHDR,parseImageSizeFromB64 只读固定偏移)。 */
const PNG_960_544 = "iVBORw0KGgoAAAANSUhEUgAAA8AAAAIgCAIAAADFh5f6AAAAAElFTkSuQmCC";
const PNG_736_736 = "iVBORw0KGgoAAAANSUhEUgAAAuAAAALgCAIAAABavFVeAAAAAElFTkSuQmCC";

describe("computeSancaiResolutionLadder(Note103 法则②判例)", () => {
  it("16:9(960×544 输入)→960×544→1440×832", () => {
    const ladder = computeSancaiResolutionLadder(960, 544);
    expect(ladder).toEqual({ w1: 960, h1: 544, w2: 1440, h2: 832 });
  });
  it("1:1(736×736 输入)→736²→1088²", () => {
    const ladder = computeSancaiResolutionLadder(736, 736);
    expect(ladder).toEqual({ w1: 736, h1: 736, w2: 1088, h2: 1088 });
  });
  it("竖图(544×960 输入,9:16)镜像:544×960→832×1440", () => {
    const ladder = computeSancaiResolutionLadder(544, 960);
    expect(ladder).toEqual({ w1: 544, h1: 960, w2: 832, h2: 1440 });
  });
  it("非正数拒绝(禁猜尺寸)", () => {
    expect(() => computeSancaiResolutionLadder(0, 100)).toThrow("正数");
    expect(() => computeSancaiResolutionLadder(Number.NaN, 100)).toThrow("正数");
  });
});

describe("parseImageSizeFromB64(PNG 头纯函数)", () => {
  it("PNG IHDR 固定偏移读宽高(含 data: 前缀与换行容错)", () => {
    expect(parseImageSizeFromB64(PNG_960_544)).toEqual({ width: 960, height: 544 });
    expect(parseImageSizeFromB64(`data:image/png;base64,${PNG_736_736}\n`)).toEqual({ width: 736, height: 736 });
  });
  it("非 PNG/JPEG 流返回 null", () => {
    expect(parseImageSizeFromB64("Zm9rZQ==")).toBeNull();
    expect(parseImageSizeFromB64("")).toBeNull();
  });
});

describe("buildShotH3SancaiApiWorkflow(三采两段组装)", () => {
  it("i2v 臂:段A 无三采链/219=true/AR 阶梯四处;段B 300 空源+339.video←300+MyShot 连 340", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      firstFrameB64: "QUJD",
      r2v: false,
      frameWidth: 960,
      frameHeight: 544,
    });
    const stageA = result.apiGraph;
    expect(stageA["4001"]).toBeUndefined();
    expect(stageA["4002"]).toBeUndefined();
    expect(stageA["4003"]).toBeUndefined();
    expect(stageA["53"]).toBeUndefined(); // 阶梯直填后 22 按需旁路删除
    expect(stageA["1061"]!.inputs.value).toBe(true); // wire 真相:true→on_true=220 i2v
    expect(stageA["2001"]!.inputs.width).toBe(960);
    expect(stageA["2001"]!.inputs.height).toBe(544);
    expect(stageA["2002"]!.inputs.width).toBe(960);
    expect(stageA["2002"]!.inputs.height).toBe(544);
    expect(stageA["3031"]!.inputs.width).toBe(1440);
    expect(stageA["3031"]!.inputs.height).toBe(832);
    // 1123 D2=A(#3):二采 3031.length 接 ["52",1] 随时长(与 2001/2002/5012 同源;52=ComfyMathExpression 在段A 保留)
    // 注:API 模板无重放生成器(K4 核毕,一次性手术脚本族)=手改+本契约测试护+同步门 sancai 指纹对护
    expect(stageA["3031"]!.inputs.length).toEqual(["52", 1]);
    expect(stageA["52"]!.class_type).toBe("ComfyMathExpression");
    expect(stageA["3002"]!.inputs["mode.width"]).toBe(1440);
    expect(stageA["3002"]!.inputs["mode.height"]).toBe(832);
    // 1208 用户裁定同图单槽:i2v 臂不吃参考,参考槽 11-18 整槽摘除(改前以分镜帧补位满槽);零悬空
    for (const id of ["11", "12", "13", "14", "15", "16", "17", "18"]) {
      expect(stageA[id]).toBeUndefined();
    }
    expect(() => assertNoDanglingRefs(stageA, "三采段A(i2v 臂)")).not.toThrow();
    expect(result.images).toEqual([{ key: "1.image", name: expect.any(String), b64: "QUJD" }]);
    // 段B 形状
    const stageB = result.stageBGraph;
    expect(Object.keys(stageB).sort()).toEqual(["300", "3061", "4001", "4002", "4003"]);
    expect(stageB["300"]!.class_type).toBe("LoadVideo");
    expect(stageB["300"]!.inputs.file).toBe("");
    expect(stageB["4002"]!.inputs.video).toEqual(["300", 0]);
    expect(stageB["4003"]!.inputs.video).toEqual(["4002", 0]);
    expect(stageB["4003"]!.inputs.filename_prefix).toBe(stageA["3071"]!.inputs.filename_prefix);
    expect(stageB["3061"]!.class_type).toBe("MyShot");
    expect(stageB["3061"]!.inputs.video).toEqual(["4003", 0]);
    expect(stageB["3061"]!.inputs.shot_id).toBe("sb-chapter-001-001");
    // 段A 前缀五段(subfolder 恒四段过 consumer 白名单)
    expect(String(stageA["3071"]!.inputs.filename_prefix)).toMatch(/^video\/漫影\/chapter-001\/sb-chapter-001-001\/[A-Za-z0-9._-]+$/);
    // uiWorkflow=画布档(MyShot properties 三键在场,段B extraPngInfo 复用)
    const uiNodes = (result.uiWorkflow as { nodes: Array<{ id: number; properties?: Record<string, unknown> }> }).nodes;
    const myShot = uiNodes.find((node) => node.id === 3061);
    expect(myShot?.properties?.myOriginProjectId).toBe("");
    expect(myShot?.properties?.myOriginEpisodeId).toBe("chapter-001");
  });

  it("r2v 臂:219=false;refs 按序占参考槽,余槽摘除不补位", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      r2v: true,
      refs: [
        { name: "角色A", kind: "character", imageName: "ref-a.jpg" },
        { name: "场景B", kind: "scene", imageName: "ref-b.jpg" },
      ],
      frameWidth: 736,
      frameHeight: 736,
    });
    const stageA = result.apiGraph;
    expect(stageA["1061"]!.inputs.value).toBe(false); // false→on_false=16 r2v
    expect(stageA["11"]!.inputs.image).toBe("ref-a.jpg");
    expect(stageA["12"]!.inputs.image).toBe("ref-b.jpg");
    expect(stageA["13"]).toBeUndefined(); // 1208 同图单槽:余槽摘除,不再拿分镜帧补位
    expect(stageA["14"]).toBeUndefined();
    for (const nid of ["2001", "3031"]) {
      expect(stageA[nid]!.inputs["ref_images.ref_image_2"]).toEqual(["12", 0]); // 第二张参考连的口要留
      expect(stageA[nid]!.inputs["ref_images.ref_image_3"]).toBeUndefined();
    }
    // 1:1 阶梯判例
    expect(stageA["2001"]!.inputs.width).toBe(736);
    expect(stageA["3031"]!.inputs.width).toBe(1088);
  });

  it("1118/1119 四采修脸臂 25 件:段A/段B 整臂摘除+全图零悬空引用(模板 5002/5100 引用 4002,段A 删 4002 不摘臂=引擎 validate_inputs 拒单;1119 双档六件漏摘=5113 投切悬空活雷)", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      r2v: false,
      frameWidth: 960,
      frameHeight: 544,
    });
    for (const id of ["25", "1065", "4100", "5002", "5006", "5011", "5012", "5013", "5014",
      "5015", "5016", "5017", "5018", "5019", "5020", "5021", "5022", "5023", "5024", "5025",
      "5109", "5110", "5111", "5113", "5100"]) {
      expect(result.apiGraph[id], `段A 应摘除 ${id}`).toBeUndefined();
      expect(result.stageBGraph[id], `段B 应摘除 ${id}`).toBeUndefined();
    }
    // 防悬空门=等价引擎 validate_inputs 拒单的组装期前置断点(双臂 r2v/i2v 均过)
    expect(() => assertNoDanglingRefs(result.apiGraph, "三采段A")).not.toThrow();
    expect(() => assertNoDanglingRefs(result.stageBGraph, "三采段B")).not.toThrow();
    const r2v = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      r2v: true,
      refs: [{ name: "角色A", kind: "character", imageName: "ref-a.jpg" }],
      frameWidth: 960,
      frameHeight: 544,
    });
    expect(() => assertNoDanglingRefs(r2v.apiGraph, "三采段A(r2v)")).not.toThrow();
  });

  it("assertNoDanglingRefs 门自证:悬空 [id,slot] 引用必 throw(1118 补防,测试不设防=静默坏到实弹)", () => {
    expect(() => assertNoDanglingRefs(
      { "4003": { class_type: "SaveVideo", inputs: { video: ["4002", 0], filename_prefix: "x" } } },
      "样例")).toThrow("悬空引用");
    expect(() => assertNoDanglingRefs(
      { "4002": { class_type: "ReCaVSRUpscale", inputs: { video: ["300", 0] } },
        "300": { class_type: "LoadVideo", inputs: { file: "" } } },
      "样例")).not.toThrow();
  });

  it("applySancaiStageBSource 回填零拷贝注解名(段A 终档→段B 300.file)", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      frameWidth: 960,
      frameHeight: 544,
    });
    applySancaiStageBSource(result.stageBGraph, { filename: "ambient_00002_.mp4", subfolder: "video/漫影/chapter-001/a" });
    expect(result.stageBGraph["300"]!.inputs.file).toBe("video/漫影/chapter-001/a/ambient_00002_.mp4 [output]");
    expect(sancaiAnnotatedVideoRef({ filename: "x.mp4", subfolder: "" })).toBe("x.mp4 [output]");
  });
});

describe("三采分派与超时(1112 recavsr-mainline)", () => {
  it("注册表:my-h3-sancai-r2v/i2v 在册 ready,锚字段全在 API 母体", () => {
    for (const id of ["my-h3-sancai-r2v", "my-h3-sancai-i2v"]) {
      const recipe = H3_WORKFLOW_RECIPES.find((item) => item.id === id);
      expect(recipe).toMatchObject({ status: "ready" });
      expect(["sancai-r2v", "sancai-i2v"]).toContain(recipe!.inputMode);
      const anchors = recipe!.anchors!;
      for (const field of [anchors.prompt, anchors.seconds, anchors.firstFrame, anchors.savePrefix, ...(anchors.resolution ?? [])]) {
        const [nodeId, key] = field!.split(".");
        expect(sancaiApi[nodeId]?.inputs[key], field).not.toBeUndefined();
      }
    }
    expect(sancaiDispatchable()).toContain("my-h3-sancai-r2v");
    expect(sancaiDispatchable()).toContain("my-h3-sancai-i2v");
  });

  it("1114 千位段编号后:sancai 母体过自家锚集(默认 REQUIRED_NODES 属 pika 族)", () => {
    expect(() => assertH3TemplateIntegrity(sancaiTemplate, SANCAI_CANVAS_ANCHORS.required)).not.toThrow();
  });

  it("分派器:sancai 族走两段组装(带 stageBGraph);缺像素宽高拒派发", () => {
    const ok = buildShotH3ApiWorkflowForRecipe("my-h3-sancai-i2v", {
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      frameWidth: 960,
      frameHeight: 544,
    } as never) as { stageBGraph?: unknown };
    expect(ok.stageBGraph).toBeTruthy();
    expect(() => buildShotH3ApiWorkflowForRecipe("my-h3-sancai-r2v", {
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
    } as never)).toThrow("首帧像素宽高");
  });

  it("超时:三采两段档 900s/300s;resolveH3ShotTimeoutS 三采=段A 档", () => {
    expect(resolveSancaiStageTimeoutS()).toEqual({ stageA: 900, stageB: 300 });
    expect(resolveTimeout("my-h3-sancai-r2v", 10)).toBe(900);
    expect(resolveTimeout("my-h3-sancai-i2v", 10, "480p")).toBe(900);
  });
});

describe("buildShotH3SancaiApiWorkflow 1113 参考槽扩展+尾帧+参考视频(1208 同图单槽后)", () => {
  it("r2v 满配:参考按序占槽(1114 自适应后 7 张参考+主图=8 预算,第8张超预算截尾摘槽),尾帧/视频缺省摘除", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      r2v: true,
      refs: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
        name: `资产${i}`, kind: i === 8 ? ("scene" as const) : ("character" as const), imageName: `ref-${i}.jpg`,
      })),
      frameWidth: 960,
      frameHeight: 544,
    });
    const a = result.apiGraph;
    const ids = ["11", "12", "13", "14", "15", "16", "17", "18"];
    ids.forEach((id, i) => {
      if (i < 7) expect(a[id]!.inputs.image).toBe(`ref-${i + 1}.jpg`);
    });
    expect(a["18"]).toBeUndefined(); // 第8张超预算被截→槽摘除,不拿分镜帧补位(1208 同图单槽)
    for (const nid of ["2001", "3031"]) {
      expect(a[nid]!.inputs["ref_images.ref_image_5"]).toEqual(["15", 0]);
      expect(a[nid]!.inputs["ref_images.ref_image_7"]).toEqual(["17", 0]);
      expect(a[nid]!.inputs["ref_images.ref_image_8"]).toBeUndefined();
    }
    // 尾帧/视频缺省:345/346 摘除 + 槽键删除(禁空喂占位)
    expect(a["31"]).toBeUndefined();
    expect(a["41"]).toBeUndefined();
    expect(a["2002"]!.inputs.last_frame).toBeUndefined();
    expect(a["2001"]!.inputs["ref_videos.ref_video_0"]).toBeUndefined();
  });

  it("1114 自适应:异图(帧+参考去重)≤4 保 max(1110 定律原面);重复图不占预算", () => {
    const few = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never, chapterId: "chapter-001", chapterLabel: "第一章",
      r2v: true, frameWidth: 960, frameHeight: 544,
      refs: [{ name: "A", kind: "character", imageName: "r1.jpg" }, { name: "B", kind: "scene", imageName: "r2.jpg" }],
    });
    expect(few.apiGraph["2001"]!.inputs.ref_image_size).toBe("max");
    expect(few.apiGraph["3031"]!.inputs.ref_image_size).toBe("max");
    // 8 张参考里只有 2 张异图 → 去重后各占一槽(1208 同图单槽),仍 max
    const dup = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never, chapterId: "chapter-001", chapterLabel: "第一章",
      r2v: true, frameWidth: 960, frameHeight: 544,
      refs: Array.from({ length: 8 }, (_, i) => ({ name: `x${i}`, kind: "character" as const, imageName: i % 2 ? "a.jpg" : "b.jpg" })),
    });
    expect(dup.apiGraph["2001"]!.inputs.ref_image_size).toBe("max");
    expect(dup.apiGraph["3031"]!.inputs.ref_image_size).toBe("max");
    expect([dup.apiGraph["11"]!.inputs.image, dup.apiGraph["12"]!.inputs.image]).toEqual(["b.jpg", "a.jpg"]); // 各留第一张
    for (let id = 13; id <= 18; id += 1) expect(dup.apiGraph[String(id)]).toBeUndefined();
  });

  it("1114 自适应:5+ 异图降 match(实测 9 异图/大参考数×max=引擎原生崩)", () => {
    const many = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never, chapterId: "chapter-001", chapterLabel: "第一章",
      r2v: true, frameWidth: 960, frameHeight: 544,
      refs: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ name: `x${i}`, kind: "character" as const, imageName: `d${i}.jpg` })),
    });
    expect(many.apiGraph["2001"]!.inputs.ref_image_size).toBe("match");
    expect(many.apiGraph["3031"]!.inputs.ref_image_size).toBe("match");
    expect(many.apiGraph["17"]!.inputs.image).toBe("d7.jpg");
    expect(many.apiGraph["18"]).toBeUndefined(); // 第8张超预算截尾→槽摘除(1208 同图单槽)
  });

  it("endFrame 有=345 注入+last_frame 保持;i2v 臂参考槽整槽摘除", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      firstFrameB64: "QUJD",
      r2v: false,
      endFrame: "end-frame.jpg",
      frameWidth: 960,
      frameHeight: 544,
    });
    const a = result.apiGraph;
    expect(a["31"]!.inputs.image).toBe("end-frame.jpg");
    expect(a["2002"]!.inputs.last_frame).toEqual(["31", 0]);
    for (const id of ["11", "12", "13", "14", "15", "16", "17", "18"]) {
      expect(a[id]).toBeUndefined(); // 1208 同图单槽:i2v 臂不拿分镜帧补位
    }
  });

  it("videoRef 有=346 注入 file+16.ref_videos 槽保持", () => {
    const result = buildShotH3SancaiApiWorkflow({
      shot: makeShot() as never,
      chapterId: "chapter-001",
      chapterLabel: "第一章",
      r2v: true,
      videoRef: "motion-ref.mp4",
      refs: [{ name: "角色A", kind: "character", imageName: "ref-a.jpg" }],
      frameWidth: 960,
      frameHeight: 544,
    });
    const a = result.apiGraph;
    expect(a["41"]!.inputs.file).toBe("motion-ref.mp4");
    expect(a["42"]!.inputs.video).toEqual(["41", 0]); // VIDEO→IMAGE 桥
    expect(a["2001"]!.inputs["ref_videos.ref_video_0"]).toEqual(["42", 0]);
  });
});

// ── 1130 单镜音频参考物料 T2(设计 §节点与接线契约;audioRef 缺省 undefined=零注入)──────────────────────
// 改前基线=缺省输入段A+段B 全量序列化,真源在仓库 fixtures(2026-12-01 评审裁定迁入:
// 任务档收口归档移位会断 import;生成脚本 .zcode/workflow-drafts/t2-sancai-baseline-1130.ts)。
import baselineStageA from "./__fixtures__/baseline-stage-a.json";

/** T2 基线对照输入(与生成脚本 t2-sancai-baseline-1130.ts 逐字段同源镜像,改一处须改两处)。 */
const SANCAI_BASELINE_INPUT = {
  shot: makeShot(),
  chapterId: "chapter-001",
  chapterLabel: "第一章",
  r2v: true,
  refs: [
    { name: "角色A", kind: "character" as const, imageName: "ref-a.jpg" },
    { name: "场景B", kind: "scene" as const, imageName: "ref-b.jpg" },
  ],
  frameWidth: 960,
  frameHeight: 544,
};

describe("buildShotH3SancaiApiWorkflow 参考音频注入(1130 单镜音频参考物料 T2)", () => {
  it("a. 缺省 audioRef=零注入:段A/段B 与 1208 同图单槽后的基线逐键一致(AC4 现行为零变门)", () => {
    const result = buildShotH3SancaiApiWorkflow(SANCAI_BASELINE_INPUT);
    expect(JSON.stringify(result.apiGraph)).toBe(JSON.stringify(baselineStageA.stageA));
    expect(JSON.stringify(result.stageBGraph)).toBe(JSON.stringify(baselineStageA.stageB));
  });

  it("b. 注入态接线(design §节点与接线契约):1005 空串占位+1063/3045 双锁+四连线改写+images 音频条目", () => {
    const result = buildShotH3SancaiApiWorkflow({
      ...SANCAI_BASELINE_INPUT,
      firstFrameB64: "QUJD",
      audioRef: { name: "s03-line.wav", b64: "d2F2" },
    });
    const a = result.apiGraph;
    // 1005 LoadAudio:audio 预置空串占位(后端 apply_image_injections execute.py:313 按 key=1005.audio 写回,字段须已存在)
    expect(a["1005"]).toEqual({ class_type: "LoadAudio", inputs: { audio: "" } });
    // 段A 锁 1063:model←1071 / av_latent←2012 / audio_vae←1004 / audio←1005
    expect(a["1063"]).toEqual({ class_type: "MiniMaxH3NativeAudioLock", inputs: { model: ["1071", 0], av_latent: ["2012", 0], audio_vae: ["1004", 0], audio: ["1005", 0] } });
    // 二采重锁 3045:model←3044 / av_latent←3003(3003 出口 latent 无掩码,二采对音频流重新加噪,段A 锁定音频到 p2 即失)——audio_vae/audio 与段A 锁同口
    expect(a["3045"]).toEqual({ class_type: "MiniMaxH3NativeAudioLock", inputs: { model: ["3044", 0], av_latent: ["3003", 0], audio_vae: ["1004", 0], audio: ["1005", 0] } });
    // 四连线改写(AudioLock 输出口 model=0/av_latent=1):2031.model/2032.latent_image 穿 1063,3042.model/3043.latent_image 穿 3045
    expect(a["2031"]!.inputs.model).toEqual(["1063", 0]);
    expect(a["2032"]!.inputs.latent_image).toEqual(["1063", 1]);
    expect(a["3042"]!.inputs.model).toEqual(["3045", 0]);
    expect(a["3043"]!.inputs.latent_image).toEqual(["3045", 1]);
    // images 通道:首帧在前,音频条目追加(key=节点号.字段名,同 9.image/1.image 语义)
    expect(result.images).toEqual([
      { key: "1.image", name: a["1"]!.inputs.image, b64: "QUJD" },
      { key: "1005.audio", name: "s03-line.wav", b64: "d2F2" },
    ]);
    // 注入态两段图防悬空门零抛
    expect(() => assertNoDanglingRefs(result.apiGraph, "三采段A(注入态)")).not.toThrow();
    expect(() => assertNoDanglingRefs(result.stageBGraph, "三采段B(注入态)")).not.toThrow();
  });

  it("c. 注入态防悬空门双臂(r2v/i2v):段A 恰增 3 节点+两段图零抛", () => {
    for (const r2v of [true, false]) {
      const result = buildShotH3SancaiApiWorkflow({
        ...SANCAI_BASELINE_INPUT,
        r2v,
        audioRef: { name: "s03-line.wav", b64: "d2F2" },
      });
      // 结构:段A=同图单槽后的基线(r2v 两张参考 53 / i2v 零张参考 51)+注入 3(1005/1063/3045);段B 零变恒 5
      expect(Object.keys(result.apiGraph)).toHaveLength(r2v ? 56 : 54);
      expect(Object.keys(result.stageBGraph)).toHaveLength(5);
      expect(() => assertNoDanglingRefs(result.apiGraph, `三采段A(注入态 r2v=${r2v})`)).not.toThrow();
      expect(() => assertNoDanglingRefs(result.stageBGraph, `三采段B(注入态 r2v=${r2v})`)).not.toThrow();
    }
  });
});

// 12-01 台词通道 R5:组装器读取英译 h3DescEn(implement.md Task 5)。
// 同一镜两次组装:缺物料→提示词描述段=中文(现状);有效物料→英文进提示词、
// 中文描述消失;MyShot 节点标签恒中文(节点标签不进提示词)。
describe("组装器读取英译 h3DescEn(12-01)", () => {
  async function shotWithEn(): Promise<ReturnType<typeof makeShot> & { h3DescEn: StoryboardH3DescEn }> {
    const base = makeShot();
    const material: StoryboardH3DescEn = {
      videoDesc: "A stone bridge in the rainy night",
      action: "Rain falls; ripples spread on the river",
      sourceSha256: await h3DescEnSourceSha256(base),
      origin: "auto",
      updatedAt: 1,
    };
    return { ...base, h3DescEn: material };
  }

  it("h3DescEn 缺→提示词含中文 videoDesc(现状兜底)", () => {
    const { ui } = buildShotH3Workflow({ shot: makeShot(), chapterId: "chapter-001", chapterLabel: "第一章" });
    expect(String(nodeWidgets(ui, 14)[0])).toContain("雨夜中的石桥");
  });

  it("h3DescEn 有效→提示词含英文描述与动作、不含中文描述;MyShot 标签仍中文", async () => {
    const shot = await shotWithEn();
    const { ui } = buildShotH3Workflow({ shot, chapterId: "chapter-001", chapterLabel: "第一章" });
    const prompt = String(nodeWidgets(ui, 14)[0]);
    expect(prompt).toContain("A stone bridge in the rainy night");
    expect(prompt).toContain("Rain falls; ripples spread on the river");
    expect(prompt).not.toContain("雨夜中的石桥");
    expect(prompt).not.toContain("雨幕落下");
    expect(nodeWidgets(ui, 100)).toEqual(["sb-chapter-001-001", "S01", "雨夜中的石桥", "图✓"]);
  });

  // 1201 实弹追加(a-s12:仅旁白镜的 sound 中文被模型当人声念出):sound 译文进 overall_soundscape。
  it("sound 译文有效→overall_soundscape 用英文音效、不含中文 sound;物料无 sound 译文→回落中文(现状)", async () => {
    const base = makeShot({ sound: "音效：满屋嘈杂渐弱至无，只剩一盏灯芯燃烧的细微噼啪" } as Partial<StoryboardItem>);
    const withSound: StoryboardH3DescEn = {
      videoDesc: "A stone bridge in the rainy night",
      action: "Rain falls; ripples spread on the river",
      sound: "SFX: the room's murmur fades to nothing; only a lamp wick crackles softly.",
      sourceSha256: await h3DescEnSourceSha256(base),
      origin: "auto",
      updatedAt: 1,
    };
    const en = buildShotH3Workflow({ shot: { ...base, h3DescEn: withSound }, chapterId: "chapter-001", chapterLabel: "第一章" });
    const promptEn = String(nodeWidgets(en.ui, 14)[0]);
    expect(promptEn).toContain("overall_soundscape: SFX: the room's murmur fades to nothing; only a lamp wick crackles softly.");
    expect(promptEn).not.toContain("满屋嘈杂");
    const zh = buildShotH3Workflow({ shot: base, chapterId: "chapter-001", chapterLabel: "第一章" });
    expect(String(nodeWidgets(zh.ui, 14)[0])).toContain("overall_soundscape: 音效：满屋嘈杂渐弱至无");
  });

  it("Ref2VA 组装器同款取英译(动作段一并替换)", async () => {
    const shot = await shotWithEn();
    const { ui } = buildShotH3RefWorkflow({ shot, chapterId: "chapter-001", chapterLabel: "第一章", refs: [] });
    const prompt = String(nodeWidgets(ui, 14)[0]);
    expect(prompt).toContain("A stone bridge in the rainy night");
    expect(prompt).not.toContain("雨夜中的石桥");
  });

  it("multiseg 组装器同款取英译(分段大文本进 100.long_prompt)", async () => {
    const shot = await shotWithEn();
    const result = buildShotH3MultisegApiWorkflow({ shot, chapterId: "chapter-001", chapterLabel: "第一章", recipeId: "my-h3-multiseg" });
    const longPrompt = String((result.apiGraph as typeof multisegApi)["100"]!.inputs.long_prompt);
    expect(longPrompt).toContain("A stone bridge in the rainy night");
    expect(longPrompt).not.toContain("雨夜中的石桥");
  });
});

// ── 1207 提示词扩写(Gemma4 PE):三采组装器 promptExtend 两态 ─────────────────────────────
// 用户令「扩写提示词这个必须要加,单镜这个工作流,以及 api 等,都要加上」。缺省关=现行为零变
// (段A 逐键等于扩写段入模板之前的产物——1207 用 HEAD 版组装器+模板七种入参逐字节对拍过,
// 证据 .tmp/bili-h3-prompt-enhancer-1207/stage2/pe-equiv.report.json);开=按臂定模板与图数。

import { PE_NODE_IDS, PE_STAGE_A_BUDGET_S, buildPeReferencesBlock, peFallbackToastMessage, peUsedOriginalPrompt, setCanvasPromptExtender } from "./h3-prompt-extender";
import type { ShotH3SancaiApiWorkflowResult } from "./h3-shot-video-workflow";
import type { WorkflowNode } from "./h3-workflow-shared";

type SancaiGraph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const danglingRefs = (graph: SancaiGraph): string[] => Object.entries(graph)
  .flatMap(([id, node]) => Object.entries(node.inputs)
    .filter(([, value]) => Array.isArray(value) && typeof value[0] === "string" && !(value[0] in graph))
    .map(([slot]) => `${id}.${slot}`));
const sancaiInput = (extra: Record<string, unknown> = {}) => ({
  shot: makeShot() as never, chapterId: "chapter-001", chapterLabel: "第一章",
  firstFrameB64: "QUJD", frameWidth: 960, frameHeight: 544, ...extra,
}) as never;
const uiNode = (ui: Record<string, unknown>, id: number) =>
  (ui.nodes as Array<{ id: number; mode?: number; widgets_values?: unknown[] }>).find((node) => node.id === id);

describe("提示词扩写 promptExtend(1207 Gemma4 PE):三采组装器两态", () => {
  it("缺省关:段A 无任何扩写节点、三个 prompt 回接节点 21、零悬空;节点册=开态减扩写段;界面图开关置 False", () => {
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false }));
    const on = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, promptExtend: true }));
    const stageA = off.apiGraph as SancaiGraph;
    for (const id of PE_NODE_IDS) expect(stageA[id]).toBeUndefined();
    for (const target of ["2002", "2001", "3031"]) expect(stageA[target]!.inputs.prompt).toEqual(["21", 0]);
    expect(Object.keys(stageA)).toEqual(Object.keys(on.apiGraph).filter((id) => !(PE_NODE_IDS as readonly string[]).includes(id)));
    expect(danglingRefs(stageA)).toEqual([]);
    expect(nodeWidgets(off.uiWorkflow, 6031)).toEqual([false]);
    expect(nodeWidgets(off.uiWorkflow, 6008)).toEqual([false]);
  });

  it("开·首帧臂无尾帧:只看主图,首帧模板(推导件);组装器删了节点 31 与画幅节点 53 后扩写段不悬空", () => {
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, promptExtend: true }));
    const a = result.apiGraph as SancaiGraph;
    expect(a["6031"]!.inputs.value).toBe(true);
    expect(a["6008"]!.inputs.value).toBe(false);
    expect(a["53"]).toBeUndefined();
    expect(a["31"]).toBeUndefined();
    // 画幅实参直填两个表达式节点(模板里取自 53 的两个出口)
    for (const id of ["6003", "6004"]) {
      expect([a[id]!.inputs["values.a"], a[id]!.inputs["values.b"]]).toEqual([960, 544]);
    }
    // 推演:1061 真(首帧臂)→ 模板族真支 → 形态开关假 → 首帧模板
    expect(a["6011"]!.inputs.on_true).toEqual(["6009", 0]);
    expect(a["6009"]!.inputs.on_false).toEqual(["6006", 0]);
    expect(a["6022"]!.inputs["images.image1"]).toEqual(["1", 0]);
    expect(a["6022"]!.inputs["images.image2"]).toBeUndefined();
    expect(a["6033"]!.inputs.on_true).toBeUndefined(); // 尾帧节点不在图内 → 口被清
    expect(a["6033"]!.inputs.switch).toEqual(["1061", 0]);
    for (const target of ["2002", "2001", "3031"]) expect(a[target]!.inputs.prompt).toEqual(["6032", 0]);
    expect(danglingRefs(a)).toEqual([]);
    expect(nodeWidgets(result.uiWorkflow, 6031)).toEqual([true]);
    expect(nodeWidgets(result.uiWorkflow, 6008)).toEqual([false]);
  });

  it("开·首帧臂带尾帧:首尾帧模板(官方原文),图 2 = 尾帧;界面图里尾帧节点被激活", () => {
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, promptExtend: true, endFrame: "tail.png" }));
    const a = result.apiGraph as SancaiGraph;
    expect(a["6008"]!.inputs.value).toBe(true);
    expect(a["31"]!.inputs.image).toBe("tail.png");
    expect(a["6009"]!.inputs.on_true).toEqual(["6007", 0]);
    expect(a["6022"]!.inputs["images.image2"]).toEqual(["6013", 0]);
    expect(a["6013"]!.inputs.on_true).toEqual(["6033", 0]);
    expect(a["6033"]!.inputs.on_true).toEqual(["31", 0]);
    expect(danglingRefs(a)).toEqual([]);
    // 位置值与具名值都写:装机前端 1.59.6 开启按名取值时只认具名值,模板里节点 31 两处原本就不一致
    expect(uiNode(result.uiWorkflow, 31)).toMatchObject({ mode: 0, widgets_values: ["tail.png", "image"], widgets_values_named: { image: "tail.png" } });
    expect(nodeWidgets(result.uiWorkflow, 6008)).toEqual([true]);
    expect(nodeWidgets(result.uiWorkflow, 1061)).toEqual([true]); // 开态按臂置位:首帧臂
    // 两张图的现装只属于参考图臂:首帧臂带尾帧时,界面图的引用块文字与连线表保持关态原样
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, endFrame: "tail.png" }));
    expect(nodeWidgets(result.uiWorkflow, 6026)).toEqual(nodeWidgets(off.uiWorkflow, 6026));
    expect(result.uiWorkflow.links).toEqual(off.uiWorkflow.links);
  });

  it("开·参考图臂零参考:参考图模板 + 单张引用块(推导件),两级闸关 → 只看主图", () => {
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true })); // r2v 缺省 true
    const a = result.apiGraph as SancaiGraph;
    expect(a["6008"]!.inputs.value).toBe(false);
    expect(a["6011"]!.inputs.on_false).toEqual(["6010", 0]);
    expect(a["6012"]!.inputs.on_false).toEqual(["6025", 0]);
    expect(a["6022"]!.inputs["images.image2"]).toEqual(["6013", 0]);
    expect(a["6022"]!.inputs["images.image3"]).toEqual(["6014", 0]);
    expect(danglingRefs(a)).toEqual([]);
  });

  it("开·参考图臂一张参考(两张图):引用块按同一算式现装,图 3 不喂", () => {
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({
      promptExtend: true, refs: [{ name: "角色甲", kind: "character", imageName: "ref-a.png" }],
    }));
    const a = result.apiGraph as SancaiGraph;
    expect(a["6008"]!.inputs.value).toBe(true);
    expect(a["6012"]!.inputs.on_true).toEqual(["6026", 0]);
    expect(a["6026"]!.inputs.f_string).toBe(buildPeReferencesBlock(2));
    expect(a["6026"]!.inputs.f_string).not.toBe(sancaiApi["6026"]!.inputs.f_string);
    expect(a["11"]!.inputs.image).toBe("ref-a.png");
    expect(a["6022"]!.inputs["images.image3"]).toBeUndefined();
    expect(danglingRefs(a)).toEqual([]);
  });

  it("开·参考图臂多张参考:官方三张引用块原文不动,图 2/3 = 前两张参考", () => {
    const refs = ["a", "b", "c"].map((x) => ({ name: `角色${x}`, kind: "character" as const, imageName: `ref-${x}.png` }));
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true, refs }));
    const a = result.apiGraph as SancaiGraph;
    expect(a["6026"]!.inputs.f_string).toBe(sancaiApi["6026"]!.inputs.f_string);
    expect([a["11"]!.inputs.image, a["12"]!.inputs.image]).toEqual(["ref-a.png", "ref-b.png"]);
    expect(a["6022"]!.inputs["images.image3"]).toEqual(["6014", 0]);
    expect(a["6014"]!.inputs.on_false).toEqual(["6034", 0]);
    expect(a["6034"]!.inputs.on_true).toEqual(["12", 0]);
    expect(danglingRefs(a)).toEqual([]);
  });

  it("引用块算式:1 张 = 模板推导件(6025),3 张 = 官方原文(6026);越界拒", () => {
    expect(buildPeReferencesBlock(1)).toBe(sancaiApi["6025"]!.inputs.f_string);
    expect(buildPeReferencesBlock(3)).toBe(sancaiApi["6026"]!.inputs.f_string);
    expect(() => buildPeReferencesBlock(0)).toThrow("引用图数");
    expect(() => buildPeReferencesBlock(4)).toThrow("引用图数");
  });

  it("超时:开态段A 多留扩写预算;关态与改前相同;非三采配方不受影响", () => {
    expect(resolveSancaiStageTimeoutS()).toEqual({ stageA: 900, stageB: 300 });
    expect(resolveSancaiStageTimeoutS(true)).toEqual({ stageA: 900 + PE_STAGE_A_BUDGET_S, stageB: 300 });
    expect(resolveTimeout("my-h3-sancai-i2v", 5)).toBe(900);
    expect(resolveTimeout("my-h3-sancai-i2v", 5, "960p", true)).toBe(900 + PE_STAGE_A_BUDGET_S);
    expect(resolveTimeout("my-h3-multiseg", 5, "960p", true)).toBe(600 + 5 * 300);
    expect(resolveTimeout(DEFAULT_H3_RECIPE_ID, 5, "960p", true)).toBe(2700);
  });

  it("注册表分派把 promptExtend 传到三采组装器;段B 恒无扩写节点;非三采配方忽略该字段", () => {
    const viaRecipe = buildShotH3ApiWorkflowForRecipe("my-h3-sancai-i2v", sancaiInput({ promptExtend: true }));
    expect(viaRecipe.apiGraph["6031"]!.inputs.value).toBe(true);
    for (const id of PE_NODE_IDS) expect((viaRecipe as ShotH3SancaiApiWorkflowResult).stageBGraph[id]).toBeUndefined();
    const legacy = buildShotH3ApiWorkflowForRecipe(DEFAULT_H3_RECIPE_ID, sancaiInput({ promptExtend: true }));
    for (const id of PE_NODE_IDS) expect(legacy.apiGraph[id]).toBeUndefined();
  });

  it("空稿回退(1209):扩写开的段A 带四个回退节点——提示词选择的真支改吃空稿回退(不再直连扩写节点),「扩写状态」6038 进执行图;关态与段B 都不带", () => {
    const result = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, promptExtend: true }));
    const a = result.apiGraph;
    expect(a["6036"]).toEqual({ class_type: "StringCompare", inputs: { string_a: ["6022", 0], string_b: "", mode: "Equal", case_sensitive: true } });
    expect(a["6035"]).toEqual({ class_type: "ComfySwitchNode", inputs: { switch: ["6036", 0], on_false: ["6022", 0], on_true: ["21", 0] } });
    expect(a["6032"]!.inputs).toEqual({ switch: ["6031", 0], on_false: ["21", 0], on_true: ["6035", 0] });
    expect(a["6037"]).toEqual({ class_type: "StringCompare", inputs: { string_a: ["6032", 0], string_b: ["21", 0], mode: "Equal", case_sensitive: true } });
    expect(a["6038"]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6037", 0] } });
    for (const target of ["2002", "2001", "3031"]) expect(a[target]!.inputs.prompt).toEqual(["6032", 0]);
    expect(danglingRefs(a)).toEqual([]);
    for (const id of ["6035", "6036", "6037", "6038"]) expect(result.stageBGraph[id]).toBeUndefined();
    // 关态:四个回退节点与扩写段其余节点一并摘净(漏摘一个就悬空),prompt 回接节点 21
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false }));
    for (const id of ["6035", "6036", "6037", "6038"]) expect(off.apiGraph[id]).toBeUndefined();
    for (const target of ["2002", "2001", "3031"]) expect(off.apiGraph[target]!.inputs.prompt).toEqual(["21", 0]);
    expect(danglingRefs(off.apiGraph)).toEqual([]);
    // 参考图臂一张参考(界面图现装两行引用块、拆图 3 口那条路)同样不悬空
    const one = [{ name: "角色甲", kind: "character" as const, imageName: "ref-a.png" }];
    expect(danglingRefs(buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true, refs: one })).apiGraph)).toEqual([]);
  });

  it("空稿回退·记账界面图同态:开态与关态都留着四个回退节点(执行状态同模板),空稿回退 → 提示词选择那条线在", () => {
    type UiLinkRow = [number, number, number, number, number, string];
    /** 节点某输入口登记的连线号;口不在或没连线 = 模板漂移,抛错不静默。 */
    const slotLink = (ui: Record<string, unknown>, id: number, name: string): number => {
      const slot = ((uiNode(ui, id) as unknown as { inputs: Array<{ name: string; link: number | null }> }).inputs).find((item) => item.name === name);
      if (!slot || typeof slot.link !== "number") throw new Error(`节点 ${id} 的 ${name} 口没有连线`);
      return slot.link;
    };
    /** 连线表里这条线的前五位:连线号、起点节点、起点出口序号、终点节点、终点入口序号。 */
    const linkEnds = (ui: Record<string, unknown>, linkId: number): unknown[] => {
      const row = (ui.links as UiLinkRow[]).find((item) => item[0] === linkId);
      if (!row) throw new Error(`连线 ${linkId} 不在连线表里`);
      return row.slice(0, 5);
    };
    // 终点口 → 期望的起点:[终点节点, 终点口, 起点节点, 起点出口序号, 终点节点, 终点入口序号]
    const wiring: Array<[number, string, number, number, number, number]> = [
      [6032, "on_true", 6035, 0, 6032, 2],
      [6035, "switch", 6036, 0, 6035, 0], [6035, "on_true", 21, 0, 6035, 2], [6035, "on_false", 6022, 0, 6035, 1],
      [6036, "string_a", 6022, 0, 6036, 0],
      [6037, "string_a", 6032, 0, 6037, 0], [6037, "string_b", 21, 0, 6037, 1],
      [6038, "source", 6037, 0, 6038, 0],
    ];
    for (const promptExtend of [false, true]) {
      const result = buildShotH3SancaiApiWorkflow(sancaiInput({ r2v: false, ...(promptExtend ? { promptExtend } : {}) }));
      const ui = result.uiWorkflow;
      const state = `扩写${promptExtend ? "开" : "关"}`;
      for (const id of [6035, 6036, 6037, 6038]) {
        expect(uiNode(ui, id)?.mode, `${state} 节点 ${id}`).toBe(uiNode(sancaiTemplate, id)?.mode);
        expect(uiNode(ui, id)?.widgets_values, `${state} 节点 ${id}`).toEqual(uiNode(sancaiTemplate, id)?.widgets_values);
      }
      for (const [id, name, src, srcSlot, dst, dstSlot] of wiring) {
        expect(linkEnds(ui, slotLink(ui, id, name)), `${state} ${id}.${name}`).toEqual([slotLink(ui, id, name), src, srcSlot, dst, dstSlot]);
      }
    }
  });

  it("读痕迹 peUsedOriginalPrompt(1209):段A 回执 texts 里节点 6038 的文本为 True = 这一镜用的是原提示词;提示文案带镜序", () => {
    expect(peUsedOriginalPrompt([{ nodeId: "6038", text: "True" }])).toBe(true);
    expect(peUsedOriginalPrompt([{ nodeId: "2061", text: "p1" }, { nodeId: "6038", text: " True" }])).toBe(true);
    expect(peUsedOriginalPrompt([{ nodeId: "6038", text: "False" }])).toBe(false);
    expect(peUsedOriginalPrompt([{ nodeId: "6023", text: "True" }])).toBe(false); // 别的预览说了 True 不算
    expect(peUsedOriginalPrompt([{ text: "True" }])).toBe(false);
    expect(peUsedOriginalPrompt([])).toBe(false);
    expect(peUsedOriginalPrompt(undefined)).toBe(false);
    expect(peFallbackToastMessage()).toBe("扩写稿是空的,已自动改用原提示词出片");
    expect(peFallbackToastMessage([1])).toBe("扩写稿是空的,已自动改用原提示词出片:S01");
    expect(peFallbackToastMessage([2, 11])).toBe("扩写稿是空的,已自动改用原提示词出片:S02 S11");
  });

  it("界面图同态·参考图臂一张参考:引用块换成两行版、图 3 口拆线(连线表/起点出口/终点入口三处一致),其余连线不变", () => {
    const one = [{ name: "角色甲", kind: "character" as const, imageName: "ref-a.png" }];
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({ refs: one }));
    const on = buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true, refs: one }));
    const offExtender = uiNode(off.uiWorkflow, 6022) as unknown as WorkflowNode;
    const onExtender = uiNode(on.uiWorkflow, 6022) as unknown as WorkflowNode;
    const image3 = offExtender.inputs!.findIndex((slot) => slot.name === "images.image3");
    const linkId = offExtender.inputs![image3]!.link;
    expect(typeof linkId).toBe("number"); // 前提:关态界面图里图 3 口连着图 3 闸
    // 开态与关态都按臂置模式开关(这张模板真=首帧臂;1208 晚补关态):开态不置的话模板族、图 2 来源都走首帧族,
    // 下面这条两行引用块根本不在被选中的路径上;关态不置的话记账界面图与执行图(1061.value = !r2v)不一致
    expect(nodeWidgets(on.uiWorkflow, 1061)).toEqual([false]);
    expect(nodeWidgets(off.uiWorkflow, 1061)).toEqual([false]);
    expect(nodeWidgets(on.uiWorkflow, 6026)).toEqual([buildPeReferencesBlock(2)]);
    expect(uiNode(on.uiWorkflow, 6026)).toMatchObject({ title: "扩写·引用块·2 张(同算式现装)" });
    expect(onExtender.inputs![image3]!.link).toBeNull();
    expect((uiNode(on.uiWorkflow, 6014) as unknown as WorkflowNode).outputs![0]!.links).not.toContain(linkId);
    expect(on.uiWorkflow.links).toEqual((off.uiWorkflow.links as unknown[][]).filter((row) => row[0] !== linkId));
    // 两张以上参考:官方三张引用块原文与图 3 连线都不动
    const two = [...one, { name: "角色乙", kind: "character" as const, imageName: "ref-b.png" }];
    const manyOff = buildShotH3SancaiApiWorkflow(sancaiInput({ refs: two }));
    const manyOn = buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true, refs: two }));
    expect(nodeWidgets(manyOn.uiWorkflow, 6026)).toEqual([buildPeReferencesBlock(3)]);
    expect(manyOn.uiWorkflow.links).toEqual(manyOff.uiWorkflow.links);
    expect(nodeWidgets(manyOn.uiWorkflow, 1061)).toEqual([false]);
  });

  it("画布直开链(1208 评审补):扩写开关缺省关、节点留着;显式传 promptExtend 才开并按图数置形态开关;模式开关按臂置位", () => {
    const refs = [{ name: "角色甲", kind: "character" as const, imageName: "ref-a.png" }];
    // 按号段筛(6000–6099),把只在画布里的两个预览与说明也数进来;PE_NODE_IDS 只有进执行图的 25 个(含 1209 空稿回退四节点)
    const peModes = (ui: Record<string, unknown>) => (ui.nodes as Array<{ id: number; mode?: number }>)
      .filter((node) => node.id >= 6000 && node.id <= 6099)
      .map((node) => [node.id, node.mode]);
    // [入参, 模式开关 1061]:这张模板真=首帧臂、出厂为真;参考图臂不置假会静默按首帧臂出片
    for (const [extra, mode] of [[{ r2v: false }, true], [{ refs }, false], [{}, false]] as const) {
      const workflow = buildShotH3ThreeStageWorkflow(sancaiInput(extra) as never);
      expect(nodeWidgets(workflow.ui, 6031)).toEqual([false]);
      expect(nodeWidgets(workflow.ui, 6008)).toEqual([false]);
      expect(nodeWidgets(workflow.ui, 1061)).toEqual([mode]);
      // 「节点留着」:6000 段逐个在图里,执行状态与模板相同(没被置 Never,也没被摘掉)
      expect(peModes(workflow.ui)).toEqual(peModes(sancaiTemplate));
    }
    const on = buildShotH3ThreeStageWorkflow(sancaiInput({ refs, promptExtend: true }) as never);
    expect(nodeWidgets(on.ui, 6031)).toEqual([true]);
    expect(nodeWidgets(on.ui, 6008)).toEqual([true]);
    expect(nodeWidgets(on.ui, 6026)).toEqual([buildPeReferencesBlock(2)]);
  });

  it("界面图拆线 fail-closed(1208 评审补):连线号对不上、终点不符、起点出口没登记 → 抛错不静默;没连线的口与拆过的图再拆不抛", () => {
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({
      refs: [{ name: "角色甲", kind: "character", imageName: "ref-a.png" }],
    })).uiWorkflow;
    const slot = (uiNode(off, 6022) as unknown as WorkflowNode).inputs!.findIndex((item) => item.name === "images.image3");
    const linkId = (uiNode(off, 6022) as unknown as WorkflowNode).inputs![slot]!.link;
    expect(typeof linkId).toBe("number"); // 前提:关态界面图里图 3 口连着线
    const turnOn = (ui: Record<string, unknown>) => setCanvasPromptExtender(ui, { on: true, pictures: 2, r2v: true });
    const clone = () => JSON.parse(JSON.stringify(off)) as Record<string, unknown>;
    expect(() => turnOn(clone())).not.toThrow();
    const once = clone();
    turnOn(once);
    expect(() => turnOn(once)).not.toThrow(); // 入口已无连线 = 无事可做
    const row = (ui: Record<string, unknown>) => (ui.links as unknown[][]).find((item) => item[0] === linkId)!;
    const drift = /h3-single-shot-template\.json drift: 连线 \d+ /;
    const noRow = clone();
    noRow.links = (noRow.links as unknown[][]).filter((item) => item[0] !== linkId);
    expect(() => turnOn(noRow)).toThrow(drift);
    const otherEnd = clone();
    row(otherEnd)[3] = 6014; // 连线表里这条线的终点不是扩写节点
    expect(() => turnOn(otherEnd)).toThrow(drift);
    const otherSlot = clone();
    row(otherSlot)[4] = Number(row(otherSlot)[4]) + 1; // 终点还是扩写节点,但登记的入口序号不是图 3 口
    expect(() => turnOn(otherSlot)).toThrow(drift);
    const noOrigin = clone();
    const origin = (noOrigin.nodes as WorkflowNode[]).find((item) => item.id === row(noOrigin)[1])!;
    const output = origin.outputs![Number(row(noOrigin)[2])]!;
    output.links = (output.links as number[]).filter((id) => id !== linkId); // 起点出口登记里没有它
    expect(() => turnOn(noOrigin)).toThrow(drift);
  });

  it("界面图同态缺臂别 → 抛错(开态与关态都要置模式开关,不静默按首帧臂;1208 晚补关态)", () => {
    const off = buildShotH3SancaiApiWorkflow(sancaiInput({ refs: [{ name: "角色甲", kind: "character", imageName: "ref-a.png" }] })).uiWorkflow;
    const clone = () => JSON.parse(JSON.stringify(off)) as Record<string, unknown>;
    expect(() => setCanvasPromptExtender(clone(), { on: true, pictures: 2 })).toThrow(/需要臂别/);
    expect(() => setCanvasPromptExtender(clone(), { on: false, pictures: 1 })).toThrow(/需要臂别/);
  });
});

// ── 1208 用户裁定「同一张参考图只能占一个参考位,不能占多个」(按 bug 改):同图单槽 ──────────────────
// 改前:参考槽 11–18 八个全填满——首帧臂全填分镜帧(与节点 1 九个图片入口是同一张图),参考图臂余槽
// 拿分镜帧补位。改后:参考先去重(与主图或前一张参考同名即弃),留下的按序占槽;没用到的槽整槽摘除,
// 连全图指向它的输入口一起清。ref_image_size 规则不动(异图不超过 4 张保 max,5 张及以上降 match)。

/** 图里全部 LoadImage 的图名。 */
const loadImageNames = (graph: SancaiGraph): string[] => Object.values(graph)
  .filter((node) => node.class_type === "LoadImage")
  .map((node) => String(node.inputs.image));
/** 同图单槽判据:返回出现第二次及以后的图名(应恒为空数组)。 */
const repeatedImageNames = (graph: SancaiGraph): string[] => {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of loadImageNames(graph)) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return [...repeated];
};
/** 图里全部 LoadImage 的节点号(按图内顺序)。 */
const loadImageIds = (graph: SancaiGraph): string[] =>
  Object.entries(graph).filter(([, node]) => node.class_type === "LoadImage").map(([id]) => id);
/** 条件节点的参考图口(只数 ref_images.ref_image_N;2001 另有一个出厂的裸 ref_images 键,不计入也不删)。 */
const refPorts = (graph: SancaiGraph, id: string): string[] =>
  Object.keys(graph[id]!.inputs).filter((key) => key.startsWith("ref_images.ref_image_"));
/** 记账界面图里参考图节点(1、11–18)处于执行态的那几个:节点号 → 图名。 */
const activeUiRefSlots = (ui: Record<string, unknown>): Record<string, string> => Object.fromEntries(
  [1, 11, 12, 13, 14, 15, 16, 17, 18]
    .filter((id) => uiNode(ui, id)?.mode === 0)
    .map((id) => [String(id), String(uiNode(ui, id)?.widgets_values?.[0])]),
);
/** 执行图里参考图节点(1、11–18)的 LoadImage:节点号 → 图名。 */
const execRefSlots = (graph: SancaiGraph): Record<string, string> => Object.fromEntries(
  Object.entries(graph)
    .filter(([id, node]) => node.class_type === "LoadImage" && Number(id) >= 1 && Number(id) <= 18)
    .map(([id, node]) => [id, String(node.inputs.image)]),
);
const REF_SLOT_IDS = ["11", "12", "13", "14", "15", "16", "17", "18"];
/** 宿主不传 imageName 时主图的真实缺省名(makeShot 的 id 经 safeImageId)。 */
const FRAME_IMAGE_NAME = "my-shot-h3-sb-chapter-001-001.jpg";
const distinctRefs = (count: number) => Array.from({ length: count }, (_, i) => ({
  name: `资产${i + 1}`, kind: (i === 0 ? "scene" : "character") as "scene" | "character", imageName: `ref-${i + 1}.jpg`,
}));

describe("同图单槽(1208 用户裁定):同一张参考图只占一个参考位,没用到的参考槽连输入口一起摘", () => {
  // 形状表(design §13.7;节点数按扩写关、不带尾帧/参考视频/参考音频计;两张参考时留 ref_image_0..2、摘 ref_image_3..8)
  const shapeRows: Array<{
    label: string; extra: Record<string, unknown>; loadImages: string[]; ports: number; size: "max" | "match"; nodes?: number;
  }> = [
    { label: "首帧臂(产线真实入参,零参考)", extra: { r2v: false }, loadImages: ["1"], ports: 1, size: "max", nodes: 51 },
    { label: "首帧臂带尾帧", extra: { r2v: false, endFrame: "tail.png" }, loadImages: ["1", "31"], ports: 1, size: "max", nodes: 52 },
    { label: "首帧臂扩写开", extra: { r2v: false, promptExtend: true }, loadImages: ["1"], ports: 1, size: "max", nodes: 76 },
    { label: "参考图臂零张参考", extra: {}, loadImages: ["1"], ports: 1, size: "max", nodes: 51 },
    { label: "参考图臂两张参考", extra: { refs: distinctRefs(2) }, loadImages: ["1", "11", "12"], ports: 3, size: "max", nodes: 53 },
    { label: "参考图臂三张参考", extra: { refs: distinctRefs(3) }, loadImages: ["1", "11", "12", "13"], ports: 4, size: "max", nodes: 54 },
    { label: "参考图臂四张参考", extra: { refs: distinctRefs(4) },
      loadImages: ["1", "11", "12", "13", "14"], ports: 5, size: "match", nodes: 55 },
    { label: "参考图臂八张互不同名(第 8 张超预算截尾)", extra: { refs: distinctRefs(8) },
      loadImages: ["1", "11", "12", "13", "14", "15", "16", "17"], ports: 8, size: "match", nodes: 58 },
    { label: "参考含重复名", extra: { refs: [...distinctRefs(2), distinctRefs(1)[0], distinctRefs(3)[2]] },
      loadImages: ["1", "11", "12", "13"], ports: 4, size: "max", nodes: 54 },
    { label: "参考里有一张与主图同名", extra: { refs: [{ name: "分镜帧", kind: "character", imageName: FRAME_IMAGE_NAME }, ...distinctRefs(2)] },
      loadImages: ["1", "11", "12"], ports: 3, size: "max", nodes: 53 },
  ];

  it("形状逐格:段A 的 LoadImage 节点、2001/3031 的 ref_images 口连续编号无空洞、ref_image_size、段A 节点数", () => {
    for (const row of shapeRows) {
      const a = buildShotH3SancaiApiWorkflow(sancaiInput(row.extra)).apiGraph;
      expect(loadImageIds(a), row.label).toEqual(row.loadImages);
      for (const nid of ["2001", "3031"]) {
        const ports = refPorts(a, nid);
        expect(ports, `${row.label} ${nid}`).toEqual(Array.from({ length: row.ports }, (_, n) => `ref_images.ref_image_${n}`));
        ports.forEach((port, n) => expect(a[nid]!.inputs[port], `${row.label} ${nid}.${port}`).toEqual([row.loadImages[n], 0]));
        expect(a[nid]!.inputs.ref_image_size, `${row.label} ${nid}`).toBe(row.size);
      }
      for (const id of REF_SLOT_IDS) {
        if (!row.loadImages.includes(id)) expect(a[id], `${row.label} 节点 ${id}`).toBeUndefined();
      }
      expect(danglingRefs(a), row.label).toEqual([]);
      if (row.nodes !== undefined) expect(Object.keys(a), row.label).toHaveLength(row.nodes);
    }
  });

  it("同图单槽判据:形状表每一行再加参考音频/参考视频/扩写开,段A 与段B 的 LoadImage 图名两两不同、零悬空", () => {
    const overlays: Array<{ label: string; extra: Record<string, unknown> }> = [
      { label: "裸入参", extra: {} },
      { label: "带参考音频", extra: { audioRef: { name: "s03-line.wav", b64: "d2F2" } } },
      { label: "带参考视频", extra: { videoRef: "motion-ref.mp4" } },
      { label: "扩写开", extra: { promptExtend: true } },
    ];
    for (const row of shapeRows) {
      for (const overlay of overlays) {
        const label = `${row.label}·${overlay.label}`;
        const result = buildShotH3SancaiApiWorkflow(sancaiInput({ ...row.extra, ...overlay.extra }));
        const a = result.apiGraph;
        const b = result.stageBGraph;
        expect(repeatedImageNames(a), label).toEqual([]);
        expect(repeatedImageNames(b), label).toEqual([]);
        expect(danglingRefs(a), label).toEqual([]);
        expect(danglingRefs(b), label).toEqual([]);
      }
    }
  });

  it("产线形态(发车宿主真实入参走分派器,扩写两态):段A 只剩节点 1 一个 LoadImage,2001/3031 只剩 ref_image_0,裸 ref_images 键不删,images 通道恰一条", () => {
    for (const promptExtend of [false, true]) {
      const result = buildShotH3ApiWorkflowForRecipe("my-h3-sancai-i2v", sancaiInput(promptExtend ? { promptExtend } : {})) as ShotH3SancaiApiWorkflowResult;
      const a = result.apiGraph;
      expect(loadImageIds(a)).toEqual(["1"]);
      expect(a["1"]!.inputs.image).toBe(FRAME_IMAGE_NAME);
      for (const id of REF_SLOT_IDS) expect(a[id]).toBeUndefined();
      for (const nid of ["2001", "3031"]) {
        expect(refPorts(a, nid)).toEqual(["ref_images.ref_image_0"]);
        expect(a[nid]!.inputs["ref_images.ref_image_0"]).toEqual(["1", 0]);
      }
      expect(a["2001"]!.inputs.ref_images).toBe(""); // 出厂的裸键:值是空串,不是连线,不删
      expect(result.images).toEqual([{ key: "1.image", name: FRAME_IMAGE_NAME, b64: "QUJD" }]);
    }
  });

  it("ref_image_size 规则不动:主图+去重后的参考不超过 4 张保 max,5 张及以上降 match(产线单图形态在内)", () => {
    const size = (extra: Record<string, unknown>) => {
      const a = buildShotH3SancaiApiWorkflow(sancaiInput(extra)).apiGraph;
      return [a["2001"]!.inputs.ref_image_size, a["3031"]!.inputs.ref_image_size];
    };
    expect(size({ r2v: false })).toEqual(["max", "max"]); // 产线单图形态
    expect(size({ refs: distinctRefs(3) })).toEqual(["max", "max"]); // 连主图共 4 张
    expect(size({ refs: distinctRefs(4) })).toEqual(["match", "match"]); // 连主图共 5 张
    expect(size({ refs: [...distinctRefs(2), distinctRefs(3)[2], distinctRefs(3)[2]] })).toEqual(["max", "max"]); // 重复的不计
  });

  it("记账界面图与执行图一致:参考图节点激活态的图名集合 = 执行图同号 LoadImage 的图名集合;其余槽仍是旁路与占位名", () => {
    const cases: Array<{ label: string; extra: Record<string, unknown> }> = [
      { label: "首帧臂", extra: { r2v: false } },
      { label: "参考图臂零张", extra: {} },
      { label: "参考图臂两张", extra: { refs: distinctRefs(2) } },
      { label: "参考图臂八张", extra: { refs: distinctRefs(8) } },
    ];
    for (const item of cases) {
      const result = buildShotH3SancaiApiWorkflow(sancaiInput(item.extra));
      const active = activeUiRefSlots(result.uiWorkflow);
      expect(active, item.label).toEqual(execRefSlots(result.apiGraph));
      for (const id of REF_SLOT_IDS) {
        if (active[id] !== undefined) continue;
        expect(uiNode(result.uiWorkflow, Number(id)), `${item.label} 节点 ${id}`)
          .toMatchObject({ mode: 4, widgets_values: ["manying-shot-h3-ref-placeholder.jpg", "image"] });
      }
    }
  });

  it("重复参考不占位、提示词序号跟得上:[角色A、与主图同名的参考、场景B、重名的角色A] → 槽位 11=角色A、12=场景B", () => {
    const character = { name: "角色A", kind: "character" as const, imageName: "ref-a.jpg" };
    const scene = { name: "场景B", kind: "scene" as const, imageName: "ref-b.jpg" };
    const a = buildShotH3SancaiApiWorkflow(sancaiInput({
      refs: [character, { name: "分镜帧", kind: "character", imageName: FRAME_IMAGE_NAME }, scene, character],
    })).apiGraph;
    expect(a["1"]!.inputs.image).toBe(FRAME_IMAGE_NAME);
    expect(a["11"]!.inputs.image).toBe("ref-a.jpg");
    expect(a["12"]!.inputs.image).toBe("ref-b.jpg");
    for (let id = 13; id <= 18; id += 1) expect(a[String(id)]).toBeUndefined();
    expect(a["2001"]!.inputs.ref_image_size).toBe("max"); // 连主图共 3 张
    const prompt = String(a["21"]!.inputs.value);
    expect(prompt).toContain("<Subject 1> is 角色A, whose appearance comes from <Picture 2>");
    expect(prompt).toContain("<Picture 3> retains the 场景B environment and lighting"); // 场景句式(buildShotH3RefPrompt 现成写法)
    expect(prompt).not.toContain("<Picture 4>"); // 被弃的参考不留悬空的序号
  });

  it("扩写开时扩写段的来源口随参考槽走:11、12 在场就留,不在场就清;整图零悬空", () => {
    const slots = (extra: Record<string, unknown>) => {
      const a = buildShotH3SancaiApiWorkflow(sancaiInput({ promptExtend: true, ...extra })).apiGraph;
      return [a["6033"]!.inputs.on_false, a["6034"]!.inputs.on_true, danglingRefs(a)];
    };
    expect(slots({ refs: distinctRefs(3) })).toEqual([["11", 0], ["12", 0], []]);
    expect(slots({ refs: distinctRefs(1) })).toEqual([["11", 0], undefined, []]);
    expect(slots({})).toEqual([undefined, undefined, []]); // 参考图臂零张参考
    expect(slots({ r2v: false })).toEqual([undefined, undefined, []]); // 首帧臂
  });
});

// ── 1208 晚(用户同意修的既有缺口):记账界面图两处与执行图对齐,扩写关也同步 ──────────────────────────
// 改前 setCanvasPromptExtender 把「按臂置模式开关 1061」与「带尾帧激活节点 31」两段挂在 state.on 上:扩写关时
// 随片记账的界面图沿用模板出厂值(模式开关真=首帧臂;节点 31 旁路占位),而执行图在两种状态下都按臂置 1061
// (h3-shot-video-workflow.ts 里 1061.value = !r2v)、有尾帧就带节点 31。改后开态关态一样做。执行图不受影响:
// 这个函数只收界面图、不接执行图(与改前指纹的对拍见 .tmp 探针门,不入库)。
const PLACEHOLDER_REF = "manying-shot-h3-ref-placeholder.jpg";
const oneRef = () => [{ name: "角色甲", kind: "character" as const, imageName: "ref-a.png" }];
/** 界面图尾帧节点 31 的读数:执行状态、位置值、具名值(装机前端 1.59.6 开启按名取值时只认具名值)。 */
const uiEndFrame = (ui: Record<string, unknown>) => {
  const node = (ui.nodes as Array<{ id: number; mode?: number; widgets_values?: unknown[]; widgets_values_named?: Record<string, unknown> }>)
    .find((item) => item.id === 31);
  return node && { mode: node.mode, name: node.widgets_values?.[0], named: node.widgets_values_named?.image };
};
const canvasTemplate = sancaiTemplateJson as unknown as Record<string, unknown>;

describe("记账界面图两处与执行图对齐(1208 晚):模式开关 1061、尾帧节点 31,扩写开与关一致", () => {
  // 入参矩阵:两态各 8 格(参考图臂零张 / 一张参考 × 尾帧有无、首帧臂 × 尾帧有无、发车宿主真实入参走分派器 × 尾帧有无)
  const matrix = (): Array<{ label: string; run: (promptExtend: boolean) => ShotH3SancaiApiWorkflowResult }> => [
    ...([0, 1] as const).flatMap((refs) => ([undefined, "tail.png"] as const).map((endFrame) => ({
      label: `参考图臂·参考 ${refs} 张·尾帧${endFrame ?? "无"}`,
      run: (promptExtend: boolean) => buildShotH3SancaiApiWorkflow(sancaiInput({
        r2v: true, ...(promptExtend ? { promptExtend } : {}), ...(endFrame ? { endFrame } : {}), ...(refs ? { refs: oneRef() } : {}),
      })),
    }))),
    ...([undefined, "tail.png"] as const).map((endFrame) => ({
      label: `首帧臂·尾帧${endFrame ?? "无"}`,
      run: (promptExtend: boolean) => buildShotH3SancaiApiWorkflow(sancaiInput({
        r2v: false, ...(promptExtend ? { promptExtend } : {}), ...(endFrame ? { endFrame } : {}),
      })),
    })),
    // 产线真实入参:发车宿主不传臂别、参考、尾帧(use-storyboard-h3-video-batch.ts),分派器按配方置首帧臂
    ...([undefined, "tail.png"] as const).map((endFrame) => ({
      label: `分派器(产线入参)·尾帧${endFrame ?? "无"}`,
      run: (promptExtend: boolean) => buildShotH3ApiWorkflowForRecipe("my-h3-sancai-i2v", sancaiInput({
        ...(promptExtend ? { promptExtend } : {}), ...(endFrame ? { endFrame } : {}),
      })) as ShotH3SancaiApiWorkflowResult,
    })),
  ];

  it("两态逐格:1061 控件值 = 执行图 1061.value;执行图有节点 31 ⇔ 界面图节点 31 执行态且两处图名相同,没有 ⇔ 出厂旁路与占位名", () => {
    for (const promptExtend of [false, true]) {
      for (const { label, run } of matrix()) {
        const where = `扩写${promptExtend ? "开" : "关"}·${label}`;
        const result = run(promptExtend);
        const api = result.apiGraph as SancaiGraph;
        // 这张模板真=首帧臂,与执行图同一极性
        expect(nodeWidgets(result.uiWorkflow, 1061)[0], `${where} 模式开关`).toBe(api["1061"]!.inputs.value);
        if (api["31"]) {
          expect(uiEndFrame(result.uiWorkflow), `${where} 尾帧节点应激活`).toEqual({ mode: 0, name: "tail.png", named: "tail.png" });
          expect(api["31"]!.inputs.image, `${where} 执行图尾帧`).toBe("tail.png");
        } else {
          expect(uiEndFrame(result.uiWorkflow), `${where} 尾帧节点应保持出厂旁路`).toMatchObject({ mode: 4, name: PLACEHOLDER_REF });
          expect(api["2002"]!.inputs.last_frame, `${where} 执行图不该有 last_frame`).toBeUndefined();
        }
      }
    }
  });

  it("直盖 setCanvasPromptExtender(关态):按臂置 1061、带尾帧激活节点 31(位置值与具名值都写)、无尾帧不动节点 31;开态专有的两处不被带动", () => {
    const fresh = () => JSON.parse(JSON.stringify(sancaiTemplateJson)) as Record<string, unknown>;
    const withTail = fresh();
    setCanvasPromptExtender(withTail, { on: false, pictures: 2, endFrame: "tail.png", r2v: false });
    expect(nodeWidgets(withTail, 6031)).toEqual([false]);
    expect(nodeWidgets(withTail, 6008)).toEqual([false]);
    expect(nodeWidgets(withTail, 1061)).toEqual([true]); // 首帧臂
    expect(uiEndFrame(withTail)).toEqual({ mode: 0, name: "tail.png", named: "tail.png" });
    // 关态不做开态专有的两处(两行引用块、图 3 拆线):引用块文字与连线表逐字段等于模板
    expect(uiNode(withTail, 6026)).toEqual(uiNode(canvasTemplate, 6026));
    expect(withTail.links).toEqual(canvasTemplate.links);

    const referenceArm = fresh();
    setCanvasPromptExtender(referenceArm, { on: false, pictures: 1, r2v: true });
    expect(nodeWidgets(referenceArm, 1061)).toEqual([false]); // 参考图臂:改前是模板出厂的真(首帧臂极性)
    expect(uiEndFrame(referenceArm)).toEqual(uiEndFrame(canvasTemplate)); // 无尾帧:仍是出厂旁路与占位名
  });

  it("画布直开链不受影响:两臂 × 两态,节点 31 逐字段等于模板出厂,模式开关按臂", () => {
    const arms: Array<{ r2v: boolean; refs: ReturnType<typeof oneRef>; mode: boolean }> = [
      { r2v: true, refs: oneRef(), mode: false }, { r2v: false, refs: [], mode: true },
    ];
    for (const promptExtend of [false, true]) {
      for (const { r2v, refs, mode } of arms) {
        const workflow = buildShotH3ThreeStageWorkflow(sancaiInput({
          r2v, ...(refs.length ? { refs } : {}), ...(promptExtend ? { promptExtend } : {}),
        }) as never);
        const where = `扩写${promptExtend ? "开" : "关"}·${r2v ? "参考图臂" : "首帧臂"}`;
        expect(uiEndFrame(workflow.ui), where).toEqual(uiEndFrame(canvasTemplate)); // 直开链没有尾帧入参
        expect(nodeWidgets(workflow.ui, 1061), where).toEqual([mode]);
      }
    }
  });
});
