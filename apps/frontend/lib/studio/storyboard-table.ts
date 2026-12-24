import { DAOJIE_STRICT_DURATION_SECONDS } from "./daojie-duration-policy";
import { daojieFidelityBoundary } from "./daojie-generation-audit";
import { daojieCharacterExpressionGuidance } from "./daojie-character-expression";
import { getAgentSkillPreset } from "@/lib/studio/manuals";
import { detectLightingTerms, stripLightingTerms } from "@/lib/studio/director-plan";
import { VOICE_CPS_MIN } from "@/lib/studio/script-draft-metrics";
import {
  buildStoryboardVoiceoverItem,
  assertStoryboardSpeech,
  isInnerMonologueLabel,
  isNarratorSpeaker,
  type VoiceoverCharacterIdentity,
} from "@/lib/studio/chapter-voiceover";
import type {
  StoryboardItem,
  StoryboardShotSemantics,
  StoryboardVisibleCharacterSemantic,
  StoryboardVisiblePropSemantic,
  StudioSourceIdentity,
} from "@/types/studio";

export interface BuildStoryboardTableInput {
  episodeId: string;
  sourceText?: string;
  strictDaojieAdaptation?: boolean;
  scriptText: string;
  /** 导演规划摘要（ScriptPlan 关键维度文本），作为节奏/情绪基准注入 */
  scriptPlanContext?: string;
  /** 所选视觉/导演手册的分镜表阶段上下文（buildStoryboardTableManualContext 产出），约束「画面描述」列风格 */
  manualContext?: string;
  /** 原著圣经注入块（formatSourceBibleContext 产出）；空圣经时省略，零影响。 */
  bibleContext?: string;
  /** 资产清单（角色/场景/道具实名列表）：分镜技能铁律「资产真实、不得编造」要求可引用资产
   *  必须真实在册——本调用链无 get_flowData 工具,清单须随消息提供,否则模型按红线拒工(2026-08-22 实证)。 */
  assetsInventory?: string;
}

export interface StoryboardTableMessages {
  system: string;
  user: string;
}

/** 解析出的一行分镜。兼容旧 14 列协议与 Toonflow 新版「场头 -> 片段 -> 7 列镜表」协议。 */
export interface StoryboardTableRow {
  index: number;
  sceneIndex?: number;
  /** Explicit production heading association; absent for unheaded legacy rows. */
  sourceEvidence?: StoryboardItem["sourceEvidence"];
  segmentTitle?: string;
  description: string;
  scene: string;
  /** 1117 C2(B2 主修):场头时辰(「## 场N:场景名｜时辰:夜·内」扩捕);存量 7/8/14/15 列无=undefined 零回归。 */
  timeOfDay?: string;
  associateAssetsNames: string[];
  duration: number;
  shotSize: string;
  cameraMove: string;
  action: string;
  orientation: string;
  spatialRelation: string;
  emotion: string;
  lines: string;
  /** 仅由明确声音意图的受控转换传入；旧表空台词仍回落旁白。 */
  speechMode?: StoryboardItem["speechMode"];
  sound: string;
  associateAssetsIds: string[];
  shotSemantics?: StoryboardShotSemantics;
}

export interface ParseStoryboardTableResult {
  rows: StoryboardTableRow[];
  errors: string[];
  warnings: string[];
}

export interface ParseStoryboardTableOptions {
  requireShotSemantics?: boolean;
}

/** 语速口径（10-14 晚 Q1 裁定：全链统一区间 2.5~4 字/秒——超标判定用上限 4、时长估算取保守端 2.5，
 *  道劫「题材豁免」已废，见分镜表手册铁律 5/剧本手册配音总量条款的区间表述）：本函数服务时长估算面
 *  （toStoryboardItems 回落算时），缺省取区间保守端 VOICE_CPS_MIN=2.5（单源家=script-draft-metrics
 *  导出，本处 import 消费，禁本地自定义再造双口径）；慢速情绪分档 2 保留（低于保守端的情绪档，
 *  与技法手册语速表慢速两行同源）。 */
const SLOW_EMOTION_HINTS = ["悲伤", "绝望", "低语", "虚弱", "哽咽", "无力", "气若游丝", "垂死"];

export function resolveSpeed(emotion: string): number {
  const text = emotion ?? "";
  if (SLOW_EMOTION_HINTS.some((hint) => text.includes(hint))) return 2;
  return VOICE_CPS_MIN;
}

/** §3.2 时长精算：duration ≥ 字数 ÷ 语速（向上取整）+ 1s 余量。纯公式，语料由调用方负责抽取。
 *  speed<=0 回落同取区间保守端 VOICE_CPS_MIN（与缺省语速同一口径，Q1）。 */
export function computeDurationSec(text: string, speed: number): number {
  const safeSpeed = speed > 0 ? speed : VOICE_CPS_MIN;
  return Math.ceil((text ?? "").length / safeSpeed) + 1;
}

export function buildStoryboardTableMessages(input: BuildStoryboardTableInput): StoryboardTableMessages {
  const skill = getAgentSkillPreset("production_execution_storyboard_table")?.content ?? "storyboardTable";
  const strict = Boolean(input.strictDaojieAdaptation && input.sourceText?.trim());
  const durationBudget = strict ? `≤${DAOJIE_STRICT_DURATION_SECONDS} 秒（3.25 分钟）` : "≤3 分钟";
  const voiceoverGuard = [
    "分镜配音硬约束：每条分镜必须填写台词字段——台词/旁白照剧本逐字照录，本场纯视觉镜写「无台词」（禁止为凑字段编造旁白，细则见下条）——作为后续配音、TTS 和角色音色绑定的输入。",
    "角色台词保留 `角色名：台词内容`，通道记法照剧本原文逐字照录，有四种写法：张嘴台词=`角色名（情绪）：`；旁白/V.S.=`旁白：内容`（逐字照录，不另造旁白）；内心独白=`角色名（OS、情绪）：`（角色本人声线，画中无人张嘴）；画外人声=`角色名（画外音、情绪）：`。禁止把 OS/画外行写成不带标记的 `角色名（情绪）：`——应用据标签决定是否张嘴，漏记法会让画中人物张嘴念画外词。本场确无任何语音的纯视觉镜写 `无台词`（纯视觉段连续 ≤15 秒），禁止为凑字段编造旁白。",
    // 1201 R8(b):视频镜画面内文字载体铁律(P2,带字物件画成假字的生成侧根治)。
    "画面文字铁律（1201）：视频镜的画面内不得出现带字物件——匾额、告示、招牌、幌子、黑板、书信、碑文等一律写「素面无字」，或让其字面不入画；角色动作含书写时，机位避开字面（背拍、过肩或物件出画）。视频模型会把被点名的带字物件画成假字。",
    "分镜序号铁律：全表分镜序号从 1 起全局连续递增（1..N），不得按场/按片段重置编号（2026-08-22 实证：逐场重编号会被解析整表拒绝）。",
    `时长预算（H3 视频线）：单集总时长 ${durationBudget}；每镜基准 8~15 秒、一镜承载 2~4 句台词——H3 成片按 17k+5 帧网格量化，最短一镜约 5.2 秒；台词、停顿与镜头停留要把时长撑满，禁 2–3 秒空镜过场；画面描述只写一个可见的戏眼/动作，时长由台词与停留承担，不为一镜堆叠多个复合交互动作（2026-10-10 裁定；11-16 单一戏眼对齐）。`,
    // 1117 C2 剧情锚定铁律(B1/B2 生成侧根治):场头承载时辰/内外景(源自剧本
    // 场头「金水塾馆 夜/内」),逐镜落库结构字段——散文化(「夜。」)与 slug
    // (-night-)只是兜底回填路,不是正路。
    "场头铁律（1117 C2）：每场标题必须写「## 场N：场景名｜时辰:时辰词·内/外｜参演角色：…」——时辰词从剧本场头逐字照录（夜/清晨/晨/日/白日/正午/黄昏/傍晚/暮），内外景标注内或外；场景名与剧本场头逐字一致，不得改写。",
    // 1117 C2(B6):出镜语义名单口径=场头在场∩镜内可见(镜外者不列),
    // 与 App 侧参考图 off-frame 滤网同向;drama 镜头段不点名(「那一片黑影」)
    // 时仍须按在场事实列出镜语义。
    "出镜语义铁律（1117 C2）：出镜语义 JSON 的 visibleCharacters = 场头在场人物 ∩ 本镜画面内可见者——镜外者不列（off-frame 防线），但画面内可见而镜头段落未点名者必须列出（名字/朝向/入镜出镜动作逐人写实，站位只填九宫格 9 个词之一（左前/中前/右前/左中/中中/右中/左后/中后/右后），禁漏在场者）。",
  ].join("\n");
  return {
    system: [skill, input.bibleContext, input.manualContext, voiceoverGuard, strict ? daojieCharacterExpressionGuidance("storyboard") : "", strict ? daojieFidelityBoundary("storyboard") : ""].filter(Boolean).join("\n\n---\n\n"),
    user: [
      `当前集ID：${input.episodeId}`,
      input.scriptPlanContext ? `导演规划要点：\n${input.scriptPlanContext}` : "",
      input.assetsInventory
        ? `## 资产清单（引用资产名称只允许使用以下真实在册资产，不得编造）\n${input.assetsInventory}`
        : "",
      input.strictDaojieAdaptation && input.sourceText?.trim() ? `本章原文（事实/时序核对真源）：\n${input.sourceText}` : "",
      "剧本正文：",
      input.scriptText,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function parseStoryboardTable(
  output: string,
  episodeId: string,
  options: ParseStoryboardTableOptions = {},
): ParseStoryboardTableResult {
  void episodeId;
  const body = extractStoryboardSegments(output);
  const rows: StoryboardTableRow[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  let currentScene = "";
  let currentSceneIndex: number | undefined;
  let currentSceneTimeOfDay: string | undefined;
  let currentSegmentTitle = "";
  let currentAssetNames: string[] = [];
  let currentAssetNamesKind: "sceneRoles" | "explicit" = "explicit";
  let currentAssetIds: string[] = [];
  const legacySceneIndexes = new Map<string, number>();

  for (const raw of body.split(/\r?\n/)) {
    const line = stripCodeFence(raw).trim();
    const sceneMeta = parseSceneHeading(line);
    if (sceneMeta) {
      currentScene = sceneMeta.scene;
      currentSceneIndex = sceneMeta.index;
      currentSceneTimeOfDay = sceneMeta.timeOfDay;
      currentSegmentTitle = "";
      currentAssetNames = sceneMeta.roles;
      currentAssetNamesKind = "sceneRoles";
      currentAssetIds = [];
      continue;
    }
    const segmentTitle = parseSegmentHeading(line);
    if (segmentTitle) {
      currentSegmentTitle = segmentTitle;
      continue;
    }
    const assetNames = parseAssetLine(line, "引用资产名称");
    if (assetNames) {
      currentAssetNames = assetNames;
      currentAssetNamesKind = "explicit";
      continue;
    }
    const assetIds = parseAssetLine(line, "引用资产ID");
    if (assetIds) {
      currentAssetIds = assetIds;
      continue;
    }
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    if (isSeparatorRow(line)) continue;

    const fields = line.slice(1, -1).split("|").map((item) => item.trim());
    if (isHeaderRow(fields)) continue;

    const index = Number.parseInt(fields[0]!, 10);
    if (!Number.isFinite(index)) {
      errors.push(`序号非法：${line}`);
      continue;
    }

    const row =
      fields.length === 16 || fields.length === 15
        ? buildLegacyRow(index, fields, warnings, legacySceneIndexes, errors)
        : fields.length === 14
        ? buildLegacyRow(index, fields, warnings, legacySceneIndexes)
        : fields.length === 8
          ? buildGroupedRow(
              index,
              fields,
              {
                scene: currentScene,
                sceneIndex: currentSceneIndex,
                segmentTitle: currentSegmentTitle,
                assetNames: currentAssetNames,
                assetNamesKind: currentAssetNamesKind,
                assetIds: currentAssetIds,
              },
              warnings,
              errors,
            )
        : fields.length === 7
          ? buildGroupedRow(
              index,
              fields,
              {
                scene: currentScene,
                sceneIndex: currentSceneIndex,
                segmentTitle: currentSegmentTitle,
                assetNames: currentAssetNames,
                assetNamesKind: currentAssetNamesKind,
                assetIds: currentAssetIds,
              },
              warnings,
            )
          : null;
    if (!row) {
      errors.push(`列数不符（应为16列、15列、14列、8列或7列，实为${fields.length}）：${line}`);
      continue;
    }
    if (fields.length === 16) {
      const mode = fields[15];
      if (mode === "spoken" || mode === "none") row.speechMode = mode;
      else if (mode !== "" && mode !== "—") {
        errors.push(`分镜 ${index} speechMode 无效`);
        continue;
      }
    }
    // 1117 C2(B2):场头时辰随场块落行(存量场头无时辰段=undefined 零回归)。
    if (currentSceneTimeOfDay && !row.timeOfDay) row.timeOfDay = currentSceneTimeOfDay;
    if (currentSceneIndex !== undefined) {
      row.sceneIndex = currentSceneIndex;
      row.sourceEvidence = {
        source: "storyboard-table",
        scene: { index: currentSceneIndex, name: currentScene },
      };
    }
    rows.push(row);
  }

  const indexError = storyboardIndexContinuityError(rows);
  if (indexError) errors.push(indexError);
  if (options.requireShotSemantics) {
    for (const row of rows) {
      if (!row.shotSemantics) {
        errors.push(`分镜 ${row.index} 缺少出镜语义JSON`);
      }
    }
  }

  return { rows, errors, warnings };
}

export interface ToStoryboardItemsOptions {
  /** 群演/未注册说话人兜底：narrator=归旁白音色（台词保留原说话人署名）。缺省严格抛错。 */
  unknownSpeaker?: "narrator";
  /** 兜底发生时的通知钩子（每镜至多一次），调用方可聚合为 warning 展示。 */
  onSpeakerFallback?: (storyboardId: string, speaker: string) => void;
  /**
   * D5(裁定⑤,10-13-audit4-downstream 批3):来源剧本指纹(所据 scriptDraft 条目 id+updatedAt,
   * 与 G3 reviewTarget 同形态)。提供时随本批写入每个分镜条目可选字段 `sourceScript`,
   * 下游 chapter-pipeline-stale 分镜层过期判定据此软标「剧本已改,分镜基于旧剧本」;
   * 未传/存量条目=不落字段,回落现行为(零回归)。
   */
  sourceScript?: { entryId: string; updatedAt: number };
}

export function toStoryboardItems(
  rows: StoryboardTableRow[],
  episodeId: string,
  characters: VoiceoverCharacterIdentity[],
  identity?: StudioSourceIdentity,
  options: ToStoryboardItemsOptions = {},
): StoryboardItem[] {
  const indexError = storyboardIndexContinuityError(rows);
  if (indexError) throw new Error(indexError);

  return rows.map<StoryboardItem>((row) => {
    const sourceDuration = row.speechMode === "none" || row.duration > 0
      ? row.duration
      : computeDurationSec(extractSpeech(row.lines), resolveSpeed(row.emotion));
    const storyboardId = `sb-${episodeId}-${String(row.index).padStart(3, "0")}`;
    const voiceover = buildStoryboardVoiceoverItem({
      ...identity,
      chapterId: episodeId,
      storyboardId,
      index: row.index,
      description: row.description,
      lines: row.lines,
      speechMode: row.speechMode,
      duration: sourceDuration,
      emotion: row.emotion,
      characters,
      unknownSpeaker: options.unknownSpeaker,
    });
    // 1201 U-A5:内心独白(OS 记法)归 narrator 是规则归类,不是「未注册说话人兜底」,不发兜底告警。
    if (
      options.onSpeakerFallback
      && voiceover.speechMode !== "none"
      && voiceover.speakerId === "narrator"
      && !isNarratorSpeaker(voiceover.speaker)
      && !isInnerMonologueLabel(voiceover.speaker)
    ) {
      options.onSpeakerFallback(storyboardId, voiceover.speaker);
    }
    return {
      ...identity,
      id: storyboardId,
      episodeId,
      index: row.index,
      trackKey: `${episodeId.split('-').at(-1) || 'ep'}-${row.index}`, // Dynamic runtime key: {episodeNumber}-{index} (e.g., "001-1" for chapter-001 scene 1)
      trackId: "",
      duration: voiceover.durationTarget,
      prompt: row.description,
      videoDesc: row.action,
      assetIds: row.associateAssetsIds,
      // 1117 C2(B1 主修):分镜表「场景」列落库——此前 row.scene 在解析层存活
      // (:49)而落库丢弃=场景链断根因;五级序场景解析第㊁级消费。空场景列=
      // undefined(零回归)。
      ...(row.scene?.trim() ? { sceneName: row.scene.trim() } : {}),
      // 1117 C2(B2):场头时辰落库(五源序时辰解析第一源);存量行无=undefined。
      ...(row.timeOfDay?.trim() ? { timeOfDay: row.timeOfDay.trim() } : {}),
      // Fresh rows replace previous provenance even when no explicit heading exists.
      sourceEvidence: row.sourceEvidence,
      shouldGenerateImage: true,
      state: "idle",
      emotion: row.emotion,
      orientation: row.orientation,
      spatialRelation: row.spatialRelation,
      associateAssetsNames: row.associateAssetsNames,
      lines: voiceover.speechMode === "none" ? row.lines : row.lines?.trim() && !["无台词", "无对白", "无", "—", "-"].includes(row.lines.trim()) ? row.lines : `${voiceover.speaker}：${voiceover.line}`,
      ...(voiceover.speechMode ? { speechMode: voiceover.speechMode } : {}),
      speechUtterances: voiceover.speechUtterances,
      speechSpeakerFallback: voiceover.speechSpeakerFallback,
      speaker: voiceover.speaker,
      speakerId: voiceover.speakerId,
      line: voiceover.line,
      ttsSpokenText: voiceover.ttsSpokenText,
      durationTarget: voiceover.durationTarget,
      voiceStyle: voiceover.voiceStyle,
      requiresFixedVoice: voiceover.requiresFixedVoice,
      sound: row.sound,
      // 景别/运镜来自分镜表列(非出镜语义 JSON),并入 shotSemantics 贯通到
      // H3 单镜组装器与生图【构图】段(09-14 上游产线 H3 对齐;此前在此断流)。
      // 仅在出镜语义已存在时并入——7 列旧协议无语义 JSON,保持 undefined 零回归。
      shotSemantics: row.shotSemantics
        ? { ...row.shotSemantics, shotSize: row.shotSize || row.shotSemantics.shotSize, cameraMove: row.cameraMove || row.shotSemantics.cameraMove }
        : row.shotSemantics,
      // D5(裁定⑤):来源剧本指纹逐镜落条目可选字段;未传=不落字段(存量回落现行为)
      ...(options.sourceScript ? { sourceScript: options.sourceScript } : {}),
    };
  });
}

/**
 * 将 canonical 分镜投影回工作流使用的 Markdown 源记录。
 *
 * JSON 编辑器只修改结构化 StoryboardItem；这里把同一批镜头同步成
 * 传统分镜表，避免把 JSON 原文写入 storyboardTable 后被下游当成 Markdown
 * 再次解析。媒体路径不写进 Markdown，生成物仍由 canonical mediaRef 保留。
 */
export function serializeStoryboardTable(items: readonly StoryboardItem[]): string {
  const ordered = items.slice().sort((left, right) => left.index - right.index);
  const includeSpeechMode = ordered.some((item) => item.speechMode !== undefined);
  const header = [
    "序号",
    "画面描述",
    "场景",
    "关联资产名称",
    "时长",
    "景别",
    "运镜",
    "角色动作",
    "朝向",
    "空间关系",
    "情绪",
    "台词",
    "音效",
    "关联资产ID",
    "出镜语义JSON",
    ...(includeSpeechMode ? ["speechMode"] : []),
  ];
  let previousScene: NonNullable<StoryboardItem["sourceEvidence"]>["scene"];
  const rows = ordered.flatMap((item) => {
    if (item.speechMode !== undefined) assertStoryboardSpeech(item);
    const scene = item.sourceEvidence?.scene;
    // 1117 C2(B1/B2 往返):场头带时辰(有值才带,存量零扰动);场景列投影
    // item.sceneName 优先/sourceEvidence.scene 兜底。
    const headingTime = item.timeOfDay?.trim();
    const headings = scene
      ? previousScene?.index === scene.index && previousScene.name === scene.name
        ? []
        : [`## 场${scene.index}：${scene.name}${headingTime ? `｜时辰:${headingTime}` : ""}`]
      // An unnumbered heading clears parser context without inventing evidence.
      : previousScene ? ["## 场：—"] : [];
    previousScene = scene;
    const row = [
      item.index,
      item.prompt,
      // 1117 C2(B1 往返):有场头溯源时投影场头名(旧测试钉:heading 名优先,
      // 不因场景列降级);无溯源(新落库场景列/存量无场头)才落 sceneName,
      // 使 serialize→parse 往返保住 sceneName 五级序第㊁级;再兜 trackKey。
      scene?.name || item.sceneName || item.trackKey || "—",
      formatTableList(item.associateAssetsNames),
      formatTableValue(item.duration),
      item.shotSemantics?.shotSize || "—",
      item.shotSemantics?.cameraMove || "—",
      item.videoDesc,
      item.orientation,
      item.spatialRelation,
      item.emotion,
      item.lines || (item.speechMode === "none" ? "无有词声" : formatSpeakerLine(item)),
      item.sound,
      formatTableList(item.assetIds),
      item.shotSemantics ? JSON.stringify(item.shotSemantics) : "—",
      ...(includeSpeechMode ? [item.speechMode ?? "—"] : []),
    ];
    return [...headings, `| ${row.map((value) => escapeTableCell(value)).join(" | ")} |`];
  });
  return [
    "<storyboardTable>",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows,
    "</storyboardTable>",
  ].join("\n");
}

function formatTableList(values: readonly string[] | undefined): string {
  return values?.length ? `[${values.join(", ")}]` : "—";
}

function formatTableValue(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "—";
}

function formatSpeakerLine(item: StoryboardItem): string {
  const speaker = item.speaker || item.speakerId || "旁白";
  const line = item.line || item.ttsSpokenText || "无台词";
  return `${speaker}：${line}`;
}

function escapeTableCell(value: unknown): string {
  return String(value ?? "")
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "／");
}

/** 取出所有 <storyboardTable>…</storyboardTable> 段并拼接；无标签则回退整段。 */
function extractStoryboardSegments(output: string): string {
  const matches = [...output.matchAll(/<storyboardTable>([\s\S]*?)<\/storyboardTable>/g)].map((m) => m[1]!.trim());
  if (matches.length) return matches.join("\n");
  return output.trim();
}

function buildLegacyRow(
  index: number,
  fields: string[],
  warnings: string[],
  sceneIndexes: Map<string, number>,
  errors?: string[],
): StoryboardTableRow {
  const descriptionRaw = fields[1]!;
  const scene = fields[2]!;
  const actionRaw = fields[7]!;
  const emotionRaw = fields[10]!;
  const sceneIndex = sceneIndexes.get(scene) ?? sceneIndexes.size + 1;
  sceneIndexes.set(scene, sceneIndex);

  collectLightingWarnings(descriptionRaw, "画面描述", warnings);
  collectLightingWarnings(actionRaw, "角色动作", warnings);
  collectLightingWarnings(emotionRaw, "情绪", warnings);

  return {
    index,
    sceneIndex,
    description: stripLightingTerms(descriptionRaw),
    scene,
    associateAssetsNames: splitBracketList(fields[3]!),
    duration: parseDuration(fields[4]!),
    shotSize: fields[5]!,
    cameraMove: fields[6]!,
    action: stripLightingTerms(actionRaw),
    orientation: fields[8]!,
    spatialRelation: fields[9]!,
    emotion: stripLightingTerms(emotionRaw),
    lines: fields[11]!,
    sound: fields[12]!,
    associateAssetsIds: splitBracketList(fields[13]!),
    shotSemantics: fields.length >= 15
      ? parseShotSemantics(fields[14]!, index, errors ?? [])
      : undefined,
  };
}

function buildGroupedRow(
  index: number,
  fields: string[],
  context: {
    scene: string;
    sceneIndex?: number;
    segmentTitle: string;
    assetNames: string[];
    /** sceneRoles=场景标题「参演角色」继承(须按镜画面过滤人物);explicit=「引用资产名称」显式指定(不动) */
    assetNamesKind?: "sceneRoles" | "explicit";
    assetIds: string[];
  },
  warnings: string[],
  errors?: string[],
): StoryboardTableRow {
  const descriptionRaw = fields[1]!;
  const soundRaw = fields[6]!;

  collectLightingWarnings(descriptionRaw, "画面描述", warnings);
  collectLightingWarnings(soundRaw, "音效", warnings);

  const description = stripLightingTerms(descriptionRaw);
  // 1117 C2(B6 生成侧滤网修):出镜语义已解析时并入名单再滤——镜内可见是语义
  // 权威,drama 镜头段不点名(S10 类行「那一片黑影」)不再把在场角色在生成
  // 即丢;镜外者仍由文本过滤(off-frame 防线 08-24 S08 实证保持)。
  const shotSemantics = fields.length === 8
    ? parseShotSemantics(fields[7]!, index, errors ?? [])
    : undefined;
  return {
    index,
    sceneIndex: context.sceneIndex,
    segmentTitle: context.segmentTitle,
    description,
    scene: context.scene,
    associateAssetsNames: filterSceneRolesToFrame(
      context.assetNames,
      context.assetNamesKind ?? "explicit",
      [fields[1], fields[5], fields[6]].filter(Boolean).join("\n"),
      shotSemantics?.visibleCharacters.map((character) => character.name),
    ),
    duration: parseDuration(fields[2]!),
    shotSize: fields[3]!,
    cameraMove: fields[4]!,
    action: description,
    orientation: "",
    spatialRelation: "",
    emotion: "",
    lines: fields[5]!,
    sound: stripLightingTerms(soundRaw),
    associateAssetsIds: context.assetIds,
    shotSemantics,
  };
}

export function parseShotSemantics(
  raw: string,
  index: number,
  errors: string[],
): StoryboardShotSemantics | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    errors.push(`分镜 ${index} 出镜语义JSON不是有效JSON`);
    return undefined;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push(`分镜 ${index} 出镜语义JSON必须是对象`);
    return undefined;
  }
  const semantic = value as Record<string, unknown>;
  const sceneViewpointId = semantic.sceneViewpointId;
  const personFree = semantic.personFree;
  const visibleCharacters = semantic.visibleCharacters;
  const visibleProps = semantic.visibleProps;
  const actionIn = semantic.actionIn;
  const actionOut = semantic.actionOut;
  if (!isNonEmptyString(sceneViewpointId) || typeof personFree !== "boolean"
    || !Array.isArray(visibleCharacters) || !Array.isArray(visibleProps)
    || !isNonEmptyString(actionIn) || !isNonEmptyString(actionOut)) {
    errors.push(`分镜 ${index} 出镜语义JSON缺少 sceneViewpointId、personFree、visibleCharacters、visibleProps、actionIn 或 actionOut`);
    return undefined;
  }
  const parsedCharacters: StoryboardVisibleCharacterSemantic[] = [];
  for (const item of visibleCharacters) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`分镜 ${index} 出镜语义JSON含非法角色项`);
      return undefined;
    }
    const character = item as Record<string, unknown>;
    if (!isNonEmptyString(character.name) || !isNonEmptyString(character.position)
      || !isNonEmptyString(character.orientation) || !isNonEmptyString(character.actionIn)
      || !isNonEmptyString(character.actionOut)) {
      errors.push(`分镜 ${index} 出镜角色必须有名称、站位、朝向、入镜动作和出镜动作`);
      return undefined;
    }
    parsedCharacters.push({
      name: character.name.trim(),
      position: character.position.trim(),
      orientation: character.orientation.trim(),
      actionIn: character.actionIn.trim(),
      actionOut: character.actionOut.trim(),
    });
  }
  if ((personFree && parsedCharacters.length > 0) || (!personFree && parsedCharacters.length === 0)) {
    errors.push(`分镜 ${index} 必须明确人物入画，或以 personFree=true 声明无人物镜头`);
    return undefined;
  }
  if (new Set(parsedCharacters.map((item) => item.name)).size !== parsedCharacters.length) {
    errors.push(`分镜 ${index} 出镜语义JSON不能重复同一角色`);
    return undefined;
  }
  const parsedProps: StoryboardVisiblePropSemantic[] = [];
  for (const item of visibleProps) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`分镜 ${index} 出镜语义JSON含非法道具项`);
      return undefined;
    }
    const prop = item as Record<string, unknown>;
    if (!isNonEmptyString(prop.name) || !isNonEmptyString(prop.position) || !isNonEmptyString(prop.state)) {
      errors.push(`分镜 ${index} 出镜道具必须有名称、位置和状态`);
      return undefined;
    }
    parsedProps.push({
      name: prop.name.trim(),
      position: prop.position.trim(),
      state: prop.state.trim(),
    });
  }
  if (new Set(parsedProps.map((item) => item.name)).size !== parsedProps.length) {
    errors.push(`分镜 ${index} 出镜语义JSON不能重复同一道具`);
    return undefined;
  }
  const transitionRaw = semantic.transitionToNext;
  let transitionToNext: StoryboardShotSemantics["transitionToNext"];
  if (transitionRaw !== undefined) {
    if (!transitionRaw || typeof transitionRaw !== "object" || Array.isArray(transitionRaw)
      || !isNonEmptyString((transitionRaw as Record<string, unknown>).styleWord)) {
      errors.push(`分镜 ${index} transitionToNext 必须是 {styleWord, moodWord?} 且 styleWord 非空`);
      return undefined;
    }
    const transition = transitionRaw as { styleWord: unknown; moodWord?: unknown };
    transitionToNext = {
      styleWord: String(transition.styleWord).trim(),
      ...(isNonEmptyString(transition.moodWord) ? { moodWord: transition.moodWord.trim() } : {}),
    };
  }
  return {
    sceneViewpointId: sceneViewpointId.trim(),
    personFree,
    visibleCharacters: parsedCharacters,
    visibleProps: parsedProps,
    actionIn: actionIn.trim(),
    actionOut: actionOut.trim(),
    ...(transitionToNext ? { transitionToNext } : {}),
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseSceneHeading(line: string): { index?: number; scene: string; timeOfDay?: string; roles: string[] } | null {
  // 1117 C2(B2 生成侧根治):场头扩捕「## 场N:场景名｜时辰:夜·内｜参演角色:…」
  // ——时辰源自剧本场头「金水塾馆 夜/内」,取「·/、/／/␣」前首词(夜·内→夜);
  // 无时辰段的旧场头(存量协议)零影响。
  const match = line.match(
    /^##\s*场\s*(\d+)?[：:]\s*(.+?)(?:\s*[｜|]\s*时辰[：:]\s*([^｜|]*))?(?:\s*[｜|]\s*参演角色[：:]\s*(.+))?$/,
  );
  if (!match) return null;
  const rawTime = (match[3] ?? "").trim();
  const timeOfDay = rawTime ? rawTime.split(/[·、／\/.．\s]+/)[0]?.trim() || undefined : undefined;
  return {
    index: match[1] ? Number.parseInt(match[1], 10) : undefined,
    scene: (match[2] ?? "").trim(),
    ...(timeOfDay ? { timeOfDay } : {}),
    roles: splitBracketList(match[4] ?? ""),
  };
}

function parseSegmentHeading(line: string): string | null {
  const match = line.match(/^###\s*(片段.+|第.+组.+)$/);
  return match?.[1]?.trim() ?? null;
}

function parseAssetLine(line: string, label: string): string[] | null {
  const normalized = line.replace(/\*\*/g, "").trim();
  const match = normalized.match(new RegExp(`^${label}[：:]\\s*(.+)$`));
  return match?.[1] ? splitBracketList(match[1]) : null;
}

function collectLightingWarnings(text: string, fieldName: string, warnings: string[]): void {
  const hits = detectLightingTerms(text);
  if (hits.length) {
    warnings.push(`${fieldName}含光影词，已剔除：${hits.join("、")}`);
  }
}

/** `[甲, 乙]` / `甲、乙` → ["甲","乙"]；`—`/空 → []。 */
/**
 * 场景段「参演角色」继承的镜级人物过滤(分镜源数据精确性,08-24 用户实证:
 * 段级 roles 被段内所有镜继承,画面无此人的镜也挂)。仅 sceneRoles 继承时
 * 过滤:名字(全名/去职业前缀/去姓)未出现在该镜画面描述/台词/音效中的
 * 人物剔除;显式「引用资产名称」行不受影响。
 */
function filterSceneRolesToFrame(
  names: string[],
  kind: "sceneRoles" | "explicit",
  frameText: string,
  /** 1117 C2(B6):出镜语义 visibleCharacters 名单——语义在场=镜内可见,直通过滤。 */
  semanticNames?: string[],
): string[] {
  if (kind !== "sceneRoles" || names.length === 0) return names;
  // 语义在场=镜内可见(权威),与文本提名并行保留(语义名与段名单名按双向
  // 包含互认,「监工赵四」vs「赵四」);两者皆无=画面外,滤除。
  const semantic = (semanticNames ?? []).map((name) => name.trim()).filter(Boolean);
  const semanticHit = (name: string): boolean =>
    semantic.some((candidate) => name === candidate
      || (name.length >= 2 && candidate.length >= 2
        && (name.includes(candidate) || candidate.includes(name))));
  const text = frameText.replace(/\s+/g, "");
  const mentioned = (name: string): boolean => {
    if (!name) return false;
    const probes = new Set<string>([name]);
    for (const pre of ["监工", "管事", "老", "年轻", "小", "断臂"]) {
      if (name.startsWith(pre) && name.length > pre.length + 1) probes.add(name.slice(pre.length));
    }
    if (name.length >= 3) probes.add(name.slice(1));
    if (name.length >= 3) probes.add(name.slice(0, 2)); // 姓(复姓如「独孤」的前两字指代)
    for (const probe of probes) {
      if (probe.length >= 2 && text.includes(probe)) return true;
    }
    return false;
  };
  if (!text) return names;
  return names.filter((name) => semanticHit(name) || mentioned(name));
}

function splitBracketList(value: string): string[] {
  const inner = value.replace(/^\[/, "").replace(/\]$/, "").trim();
  if (!inner || inner === "—" || inner === "-" || inner === "无") return [];
  return inner
    .split(/[，,、]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseDuration(value: string): number {
  const match = value.match(/(\d+(?:\.\d+)?)/);
  if (!match?.[1]) return 0;
  return Number(match[1]);
}

function storyboardIndexContinuityError(
  rows: Pick<StoryboardTableRow, "index">[],
): string | null {
  const actualIndexes = rows.map((row) => row.index);
  const isContinuous = actualIndexes.every(
    (index, offset) => index === offset + 1,
  );
  return isContinuous
    ? null
    : `分镜序号必须连续为 1..N: [${actualIndexes.join(", ")}]`;
}

/** 台词字段去掉「角色：」前缀与旁白标记，仅留实际念白用于时长精算。
 *  W0 剧本检查门单源化(10-29 design §1.2 E2):改 export——script-precheck.ts 的
 *  语速字数归一(剥标签+剥|注释列+去标点)复用本函数,禁两处各写一套剥前缀逻辑。 */
export function extractSpeech(lines: string): string {
  const text = (lines ?? "").trim();
  if (!text || text === "无台词" || text === "—") return "";
  const colonIdx = text.search(/[:：]/);
  return colonIdx >= 0 ? text.slice(colonIdx + 1).trim() : text;
}

function stripCodeFence(line: string): string {
  return line.replace(/```[a-zA-Z]*/g, "").replace(/```/g, "");
}

function isSeparatorRow(line: string): boolean {
  return /^\|[\s:|-]+\|$/.test(line);
}

function isHeaderRow(fields: string[]): boolean {
  const first = fields[0] ?? "";
  return first === "序号" || first.toLowerCase() === "index" || first === "#";
}
