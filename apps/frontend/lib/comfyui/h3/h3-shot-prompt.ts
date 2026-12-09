import {
  assertStoryboardSpeech,
  classifyDialogueChannel,
  isNarratorVoicedLabel,
  normalizeTtsSpokenText,
  splitStoryboardSpeechLine,
  type StoryboardSpeechValidationInput,
} from "@/lib/studio/chapter-voiceover";

export type H3AudioPolicy = "ambient" | "full" | "bare";

export interface H3PromptInput {
  videoDesc: string;
  speechMode?: StoryboardSpeechValidationInput["speechMode"];
  action?: string;
  cameraMove?: string;
  shotSize?: string;
  lines?: string;
  /** D1 音色锚(10-11 音频分工):full 政策 says 行渲染为
   * "says in a ${voiceMood} tone";缺省省略(=现状无锚)。dispatch 直通
   * storyboard.emotion;实弹证明 H3 无视音色指令即撤(无害试错)。 */
  voiceMood?: string;
  sound?: string;
  durationSec: number;
}

export interface H3PromptResult {
  prompt: string;
  seconds: number;
  lengthFrames: number;
}

/** 文案逐字自检门(docs/comfyui-kb/参考_文案逐字自检门.md §一)结果:
 * ok=全部在场;missing=缺席的计划文案(trim 后原文,供大白话错误指名)。 */
export interface PlannedTextVerbatimResult {
  ok: boolean;
  missing: string[];
}

/** 文案逐字自检门:派发前把「计划文案清单」逐条与最终 prompt 比对——
 * 每条必须作为**连续子串一字不差**(含标点)在场;查询集=计划清单,
 * 不以 prompt 反推;空清单/空白清单=ok(无文案镜不拦);不做宽松匹配。
 * 纯函数,不抛错,阻断决策由派发点按 missing 做。 */
export function verifyPlannedTextVerbatim(prompt: string, plannedTexts: string[]): PlannedTextVerbatimResult {
  const missing = (plannedTexts ?? [])
    .map((text) => (text ?? "").trim())
    .filter(Boolean)
    .filter((text) => !prompt.includes(text));
  return { ok: missing.length === 0, missing };
}

/** 台词行(10-11 音频分工统一判定源拆行)。 */
export interface DialogueLine {
  speaker: string;
  text: string;
}

/** 统一通道判定源拆行(12-01 R1/R2):台词列 lines 是唯一真源,张嘴/画外角色声/
 * 旁白三类归属在此单点裁决——判定只经 chapter-voiceover 的
 * splitStoryboardSpeechLine + classifyDialogueChannel + isNarratorVoicedLabel,
 * 不另立旁白集。character=张嘴行(语义收窄:不再含画外角色声行);
 * offscreen=带角色名的画外行(OS/画外/内心,不张嘴、不进提示词);
 * narrator=旁白行(精确旁白标签、旁白（情绪）、V.S.、无冒号整行)。 */
export interface SplitDialogueLines {
  character: DialogueLine[];
  offscreen: DialogueLine[];
  narrator: DialogueLine[];
}

export function splitDialogueLines(lines?: string): SplitDialogueLines {
  const character: DialogueLine[] = [];
  const offscreen: DialogueLine[] = [];
  const narrator: DialogueLine[] = [];
  for (const line of parseDialogueLines(lines)) {
    const entry = { speaker: line.speaker, text: line.text };
    if (line.narrator) narrator.push(entry);
    else if (line.offscreen) offscreen.push(entry);
    else character.push(entry);
  }
  return { character, offscreen, narrator };
}

/** 逐镜通道构成(12-01 落账分档与派发门的计数源):on=张嘴行数、
 * offscreen=画外角色声行数、narrator=旁白行数。 */
export function shotDialogueChannels(lines?: string): { on: number; offscreen: number; narrator: number } {
  const split = splitDialogueLines(lines);
  return { on: split.character.length, offscreen: split.offscreen.length, narrator: split.narrator.length };
}

/** 逐镜音频政策(10-11 音频分工 R3a):有角色行→"full"(台词烧镜内+口型),
 * 否则"ambient"(音效床,lips stay closed)。纯函数,dispatch 逐镜注入。 */
export function dialogueAudioPolicy(lines?: string): "full" | "ambient" {
  return splitDialogueLines(lines).character.length > 0 ? "full" : "ambient";
}

/** 外挂 TTS 合成文本(派生不存储,R3b):full 镜=旁白行正文按
 * normalizeTtsSpokenText 同规整拼接(纯对白镜=空串=零外挂音频);
 * 非 full 镜=原样返回 fullSpokenText(ttsSpokenText 恒全文,三消费面零波及)。 */
export function externalNarratorSpokenText(lines: string | undefined, fullSpokenText: string): string {
  const split = splitDialogueLines(lines);
  if (split.character.length === 0) return fullSpokenText;
  return normalizeTtsSpokenText(split.narrator.map((line) => line.text).join("\n"));
}

/** 计划文案清单来源(台词列):与 renderDialogue 同一解析(单一解析源,
 * 防清单与注入的传导断点)——只取角色行正文(10-11 口径:full 政策 prompt
 * 只注角色行,旁白行归外挂 TTS 不入清单);屏幕可见文字字段将来入模型时
 * 同权追加进清单。 */
export function extractPlannedDialogueTexts(lines?: string): string[] {
  return splitDialogueLines(lines).character.map((line) => line.text);
}

const FIXED_I2V_LINE = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";

export function snapH3LengthFrames(durationSec: number): number {
  const safeDuration = Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;
  const rawFrames = Math.ceil(safeDuration * 24);
  const snapped = 17 * Math.ceil(Math.max(0, rawFrames - 5) / 17) + 5;
  return Math.min(362, Math.max(124, snapped));
}

export function mapH3CameraMove(value?: string): string {
  const raw = value?.trim() ?? "";
  if (!raw) return "";
  if (/push\s*in|pull\s*out|pan\s+(left|right)|truck(?:\s+(left|right))?|tracking\s+shot|pedestal\s+(up|down)|tilt\s+(up|down)|arc\s+shot|zoom\s+(in|out)/i.test(raw)) return raw;
  if (/变焦/.test(raw)) return /拉远|出/.test(raw) ? "Zoom Out" : "Zoom In";
  if (/推|推进/.test(raw)) return "Push In";
  if (/拉|拉远/.test(raw)) return "Pull Out";
  if (/摇/.test(raw)) return /左/.test(raw) ? "Pan Left" : /右/.test(raw) ? "Pan Right" : "Pan";
  if (/横移|移/.test(raw)) return /左/.test(raw) ? "Truck Left" : /右/.test(raw) ? "Truck Right" : "Truck";
  if (/跟拍|跟/.test(raw)) return "Tracking Shot";
  if (/升/.test(raw)) return "Pedestal Up";
  if (/降/.test(raw)) return "Pedestal Down";
  if (/俯/.test(raw)) return "Tilt Down";
  if (/仰/.test(raw)) return "Tilt Up";
  if (/环绕|弧/.test(raw)) return "Arc Shot";
  return raw;
}

function parseDialogueLines(lines?: string): Array<{ speaker: string; text: string; narrator: boolean; offscreen: boolean }> {
  return (lines ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      // 12-01 单一判定源:标签/正文切分与通道判定全走 chapter-voiceover
      // (splitStoryboardSpeechLine + classifyDialogueChannel),本层不另立正则;
      // 无标签整行=旁白(不变),off 通道内再按 isNarratorVoicedLabel 分
      // narrator(旁白声线)/offscreen(画外角色声)。
      const split = splitStoryboardSpeechLine(line);
      if (split.label === undefined) return { speaker: "", text: split.text, narrator: true, offscreen: false };
      // 空正文的「标签：」在本层=无标签旁白(1201 主代理裁定 A 案):不算张嘴行、政策
      // ambient、不进 <d>;narrator 文本取空串(不念标签,混合镜的旁白拼接不混入标签
      // 字样)。共享切分保留 `(.*)` 是为选声层「旁白：」占位兜底(其兜底依赖空正文),
      // 空正文的通道语义归各层自己解释——切分仍只有 chapter-voiceover 一处。
      if (split.text === "") return { speaker: "", text: "", narrator: true, offscreen: false };
      const channel = classifyDialogueChannel(split.label);
      if (channel === "on") return { speaker: split.label, text: split.text, narrator: false, offscreen: false };
      const narratorVoiced = isNarratorVoicedLabel(split.label);
      return { speaker: split.label, text: split.text, narrator: narratorVoiced, offscreen: !narratorVoiced };
    });
}

function renderDialogue(lines: string | undefined, seconds: number, voiceMood?: string): string {
  // 10-11 音频分工:full 政策只注角色行(旁白归外挂 TTS,不进 prompt)。
  const character = splitDialogueLines(lines).character;
  if (character.length === 0) return "";
  const speakerIds = new Map<string, number>();
  let nextSpeakerId = 1;
  const mood = voiceMood?.trim();
  const rendered = character.map((line) => {
    const key = line.speaker || `S${nextSpeakerId}`;
    if (!speakerIds.has(key)) speakerIds.set(key, nextSpeakerId++);
    const speakerId = speakerIds.get(key)!;
    const speaker = line.speaker || "The speaker";
    const moodAnchor = mood ? ` in a ${mood} tone` : "";
    return `${speaker} (S${speakerId}) says${moodAnchor}: <d>[Chinese] ${line.text}</d>`;
  });
  const eventSeconds = Math.max(0, Math.ceil(seconds * 0.4));
  return `${rendered.join(" ")} At 00:${String(eventSeconds).padStart(2, "0")}.000.`;
}

function formatDescription(input: H3PromptInput, policy: H3AudioPolicy, seconds: number): string {
  // 1115 superi 审计件#6/#10 装配序单点改(J6 身份句领衔+J7 运镜前置):
  // 首句=时长媒介身份定调,镜头先于动作存在(camera 前置包裹),desc/action 随后。
  const camera = mapH3CameraMove(input.cameraMove);
  const lead = [
    `A ${seconds}-second cinematic clip.`,
    camera ? `The camera uses a ${camera}.` : "",
    input.shotSize?.trim() ?? "",
  ].filter(Boolean);
  const parts = [...lead, input.videoDesc.trim(), input.action?.trim()].filter(Boolean);
  const dialogue = policy === "full" ? renderDialogue(input.lines, seconds, input.voiceMood) : "";
  if (dialogue) parts.push(dialogue);
  else parts.push("No dialogue in this clip; the characters' lips stay closed.");
  parts.push(`At 00:${String(Math.max(0, Math.ceil(seconds * 0.4))).padStart(2, "0")}.000, the described action is visible.`);
  return parts.join(" ");
}

export function buildShotH3Prompt(input: H3PromptInput, policy: H3AudioPolicy = "ambient"): H3PromptResult {
  assertStoryboardSpeech({ speechMode: input.speechMode });
  if (input.speechMode === "none") assertStoryboardSpeech(input);
  const resolvedPolicy: H3AudioPolicy = policy === "full" || policy === "bare" ? policy : "ambient";
  const lengthFrames = snapH3LengthFrames(input.durationSec);
  const seconds = lengthFrames / 24;
  const soundscape = resolvedPolicy === "bare"
    ? "Minimal ambient sound only."
    : input.sound?.trim() || "Quiet ambience matching the scene.";
  const description = formatDescription(input, resolvedPolicy, seconds);
  const prompt = [
    FIXED_I2V_LINE,
    "",
    `integrated_multimodal_description: [Shot 1] ${description}`,
    "",
    `overall_soundscape: ${soundscape}`,
    "",
    "non_diegetic_music: None.",
  ].join("\n");
  return { prompt, seconds, lengthFrames };
}

export interface H3RefSubject {
  name: string;
  /** 定妆照在参考槽中的 <Picture> 序号(1 基)。 */
  pictureIndex: number;
}

export interface H3RefPromptInput extends H3PromptInput {
  /** 分镜图在参考槽中的 <Picture> 序号(1 基,默认 1)。 */
  storyboardPictureIndex?: number;
  /** 出镜角色(外观绑定定妆照);纯场景/道具不建 Subject。 */
  characters?: H3RefSubject[];
  /** 场景参考图(环境保持)。 */
  scene?: { name: string; pictureIndex: number };
}

/** Ref2VA 六节结构(字段名/顺序逐字对齐官方 ref 指南,
 * .agents/skills/h3-prompt-writing/references/ref-en.txt)。 */
export function buildShotH3RefPrompt(input: H3RefPromptInput, policy: H3AudioPolicy = "ambient"): H3PromptResult {
  assertStoryboardSpeech({ speechMode: input.speechMode });
  if (input.speechMode === "none") assertStoryboardSpeech(input);
  const resolvedPolicy: H3AudioPolicy = policy === "full" || policy === "bare" ? policy : "ambient";
  const lengthFrames = snapH3LengthFrames(input.durationSec);
  const seconds = lengthFrames / 24;
  const storyboardIndex = input.storyboardPictureIndex ?? 1;
  const characters = (input.characters ?? []).filter((item) => item.name.trim() && item.pictureIndex > 0);
  const subjectDefinitions = characters.length > 0
    ? `subject_definitions: ${characters
        .map((item) => `<Subject ${characters.indexOf(item) + 1}> is ${item.name.trim()}, whose appearance comes from <Picture ${item.pictureIndex}>.`)
        .join(" ")}`
    : "subject_definitions: <Subject 1> is the main character, whose appearance follows the storyboard frame.";
  const summary = `summary: Ref2VA task: a ${seconds}-second 16:9 animated clip in Chinese cinematic style. The storyboard frame <Picture ${storyboardIndex}> sets the composition and starting state; reference pictures carry identity and environment.`;
  const retentionParts = [
    `<Picture ${storyboardIndex}> (storyboard frame) is fully referenced for composition and framing`,
    ...characters.map((item) => `<Picture ${item.pictureIndex}> retains ${item.name.trim()}'s identity, face and outfit`),
  ];
  if (input.scene) {
    retentionParts.push(`<Picture ${input.scene.pictureIndex}> retains the ${input.scene.name.trim()} environment and lighting`);
  }
  const retention = `retention_analysis: ${retentionParts.join("; ")}.`;
  const soundscape = resolvedPolicy === "bare"
    ? "Minimal ambient sound only."
    : input.sound?.trim() || "Quiet ambience matching the scene.";
  const description = formatDescription(input, resolvedPolicy, seconds);
  const prompt = [
    subjectDefinitions,
    "",
    summary,
    "",
    retention,
    "",
    `detailed_description: [Shot 1] ${description}`,
    "",
    `overall_soundscape: ${soundscape}`,
    "",
    "non_diegetic_music: None.",
  ].join("\n");
  return { prompt, seconds, lengthFrames };
}

// ── multiseg 分段提示词(PRD 10-27 §14.1.3;my-h3-multiseg 适配的分段组装器)──────────────────────

export interface H3MultisegSegment {
  /** 段序(1 基)。 */
  index: number;
  /** 该段新增帧数(插件 compute_tag_chunks 口径:首段=17k+5,非首段=17 倍;
   *  非首段实际段长=frames+context_frames(模板出厂 5),恒 ≤360 帧=15s)。 */
  frames: number;
  /** 标签行时长文本((frames/fps).toFixed(3);经插件 int(d×fps) 截断还原自检)。 */
  secondsText: string;
  /** 段内容(「[Shot 1] {段文案}」,含 full 政策分配到本段的台词块)。 */
  text: string;
}

export interface H3MultisegPromptResult {
  /** 「段1:{d1}秒\n[Shot 1] {段文案}\n\n段2:…\n\noverall_soundscape: {声景}」(插件
   *  h3_utils _split_by_tag 契约:标签行独占一行,clip_tag「段1」→prefix「段」)。 */
  longPrompt: string;
  segments: H3MultisegSegment[];
  /** 名义总秒=Σ段新增帧/fps(网格量化与 durationTarget 差 ≤8 帧≈1/3s)。 */
  totalSeconds: number;
  soundscape: string;
}

export interface H3MultisegPromptInput {
  videoDesc: string;
  speechMode?: StoryboardSpeechValidationInput["speechMode"];
  /** 秒;>40 硬顶抛错(M1:40s 960P 原片≈45MB 逼近 MyShot 64MB 上限)。 */
  durationTarget: number;
  /** policy=full 时逐字入段(仅句边界分配,整句永不跨段,M4)。 */
  lines?: string;
  sound?: string;
  policy: H3AudioPolicy;
  voiceMood?: string;
  /** 缺省 24(与模板 100.fps 出厂一致)。 */
  fps?: number;
}

/** M1 硬顶:40s 960P multiseg 单镜原片≈45MB,逼近 MyShot 回写 64MB 缓冲上限——超限=片白烧数小时且永不到账。 */
export const MULTISEG_DURATION_HARD_CAP_S = 40;
/** 非首段新增帧上限(17×20;+context_frames 5 计入段长后 ≤360 帧=15s,插件 >15s 仅告警不拦,出厂即合规)。 */
const MULTISEG_NONFIRST_NEW_FRAMES_CAP = 340;
/** 总帧硬顶(40s×24fps;与 MULTISEG_DURATION_HARD_CAP_S 联动)。 */
const MULTISEG_TOTAL_FRAMES_CAP = 960;
/** 非首段锚定语(§14.1.3:固定开头短语,禁自造时间轴)。分段线扩写拼回段内容时也用它(1209)。 */
export const MULTISEG_CONTINUATION_PREFIX = "承接上段结尾画面与人物状态";

/** 分段提示词的拼装(插件 h3_utils _split_by_tag 契约):每段 = 标签行独占一行 + 段内容,段间空一行,末块声景。 */
function renderMultisegLongPrompt(segments: readonly H3MultisegSegment[], soundscape: string): string {
  return [
    ...segments.map((segment) => `段${segment.index}:${segment.secondsText}秒\n${segment.text}`),
    `overall_soundscape: ${soundscape}`,
  ].join("\n\n");
}

/** 分段算法(帧优先+17k+5 对齐,§14.1.3):总帧 T=clamp(round(秒×fps),22,960);
 *  段数 N=max(1,ceil((T−5)/340));首段新增=17k+5、非首段新增=17 整倍,总差由末段吸收
 *  (与插件 compute_tag_chunks 同哲学——声明值即插件 snap 后终值,snap 零位移)。 */
function planMultisegSegmentFrames(durationTarget: number, fps: number): number[] {
  const total = Math.min(MULTISEG_TOTAL_FRAMES_CAP, Math.max(22, Math.round(durationTarget * fps)));
  const budget = total - 5; // 首段携带 17n+5 网格的 +5 头,余量按 17 倍数分摊
  const segmentCount = Math.max(1, Math.ceil(budget / MULTISEG_NONFIRST_NEW_FRAMES_CAP));
  const steps = Math.round(budget / 17);
  const base = Math.floor(steps / segmentCount);
  const extra = steps - base * segmentCount;
  const frames: number[] = [];
  for (let i = 0; i < segmentCount; i++) {
    const k = i === segmentCount - 1 ? base + extra : base; // 总差由末段吸收
    frames.push(i === 0 ? 17 * k + 5 : 17 * k);
  }
  return frames;
}

/** 标签行秒文本(M3):(frames/fps).toFixed(3) 须过「插件 int(d×fps) 截断还原」自检
 *  Math.floor(parseFloat(text)×fps)===frames;toFixed 向下舍入跨界时 +0.001 修正。 */
function formatMultisegSeconds(frames: number, fps: number): string {
  const seconds = frames / fps;
  let text = seconds.toFixed(3);
  if (Math.floor(parseFloat(text) * fps) === frames) return text;
  text = (seconds + 0.001).toFixed(3);
  if (Math.floor(parseFloat(text) * fps) !== frames) {
    throw new Error(`multiseg 秒文本还原自检失败:${frames} 帧@${fps}fps → "${text}",请检查网格对齐`);
  }
  return text;
}

/** 台词按各段时长比例整句分配(仅句边界切;单句超段时长仍整句入段,近似如实记录 M4):
 *  逐条分给「已分/理想配额」比例最低的段,比例天然均衡且永不拆句。 */
function distributeDialogueByDuration<T>(lines: T[], segmentFrames: number[]): T[][] {
  const total = segmentFrames.reduce((sum, v) => sum + v, 0);
  const ideal = segmentFrames.map((frames) => (frames / total) * lines.length);
  const buckets: T[][] = segmentFrames.map(() => []);
  for (const line of lines) {
    let target = 0;
    for (let i = 1; i < buckets.length; i++) {
      if (buckets[i].length / Math.max(ideal[i]!, 1e-9) < buckets[target]!.length / Math.max(ideal[target]!, 1e-9)) {
        target = i;
      }
    }
    buckets[target]!.push(line);
  }
  return buckets;
}

/** multiseg 分段提示词组装器(§14.1.3):输出契约逐字钉插件解析器
 *  (h3_utils _split_by_tag/_parse_tag_line_duration)——标签行「段N:{秒}秒」独占一行,
 *  段内容 [Shot 1] official 格式,段间空一行,末块 overall_soundscape。
 *  文案逐字自检门不在本函数(与 i2v 同门:门在派发前对整份 longPrompt 校验,
 *  见 h3-shot-video-workflow.ts assertPlannedTextVerbatimGate)。 */
export function buildShotH3MultisegPrompt(input: H3MultisegPromptInput): H3MultisegPromptResult {
  assertStoryboardSpeech({ speechMode: input.speechMode });
  if (input.speechMode === "none") assertStoryboardSpeech(input);
  if (input.durationTarget > MULTISEG_DURATION_HARD_CAP_S) {
    throw new Error(
      `本镜时长 ${input.durationTarget} 秒超过 multiseg 40 秒硬顶(40s 960P 单镜原片约 45MB,逼近回写 64MB 上限,超限片永远收不回),已拒派——请拆镜或改用单段 I2V 通道`,
    );
  }
  const fps = input.fps ?? 24;
  const resolvedPolicy: H3AudioPolicy = input.policy === "full" || input.policy === "bare" ? input.policy : "ambient";
  const frames = planMultisegSegmentFrames(input.durationTarget, fps);
  const totalSeconds = frames.reduce((sum, v) => sum + v, 0) / fps;
  const soundscape = resolvedPolicy === "bare"
    ? "Minimal ambient sound only."
    : input.sound?.trim() || "Quiet ambience matching the scene.";
  const description = input.videoDesc.trim();

  // 台词(full 政策):全局说话人编号跨段一致(renderDialogue 说话人口径),按段时长比例整句分配
  const character = resolvedPolicy === "full" ? splitDialogueLines(input.lines).character : [];
  const speakerIds = new Map<string, number>();
  character.forEach((line) => {
    const key = line.speaker || "S1";
    if (!speakerIds.has(key)) speakerIds.set(key, speakerIds.size + 1);
  });
  const mood = input.voiceMood?.trim();
  const moodAnchor = mood ? ` in a ${mood} tone` : "";
  const dialogueBuckets = distributeDialogueByDuration(character, frames);

  const segments: H3MultisegSegment[] = frames.map((segmentFrames, i) => {
    const secondsText = formatMultisegSeconds(segmentFrames, fps);
    const anchor = i === 0 ? "" : `${MULTISEG_CONTINUATION_PREFIX},`;
    const dialogue = dialogueBuckets[i]!.map((line) => {
      const speaker = line.speaker || "The speaker";
      return `${speaker} (S${speakerIds.get(line.speaker || "S1")}) says${moodAnchor}: <d>[Chinese] ${line.text}</d>`;
    });
    const eventSeconds = Math.max(0, Math.ceil((segmentFrames / fps) * 0.4));
    // 1115 superi 审计件#7(J1):无台词段补 i2v 同款缺省防线(段内文本追加,
    // 标签行「段N:{秒}秒」独占契约不动,过 h3_utils _split_by_tag)。
    const dialogueBlock = dialogue.length > 0
      ? ` ${dialogue.join(" ")} At 00:${String(eventSeconds).padStart(2, "0")}.000.`
      : " No dialogue in this clip; the characters' lips stay closed.";
    const text = `[Shot 1] ${anchor}${description}${dialogueBlock}`;
    return { index: i + 1, frames: segmentFrames, secondsText, text };
  });

  return { longPrompt: renderMultisegLongPrompt(segments, soundscape), segments, totalSeconds, soundscape };
}

/** 把各段换成另一份段内容(分段线扩写用,1209):分段计划、秒数、声景都不变,只换每段的「[Shot 1] …」正文,
 *  再按同一契约拼回——标签行永远是这里拼的;换上的段正文里不能再带标签行(否则插件会多切出一段),
 *  这一条由切稿那边的守卫把着,见 h3-multiseg-prompt-extender.ts。 */
export function withMultisegSegmentTexts(plan: H3MultisegPromptResult, texts: readonly string[]): H3MultisegPromptResult {
  if (texts.length !== plan.segments.length) {
    throw new Error(`分段提示词:段正文 ${texts.length} 份与分段计划 ${plan.segments.length} 段对不上`);
  }
  const segments = plan.segments.map((segment, i) => ({ ...segment, text: texts[i]! }));
  return { ...plan, segments, longPrompt: renderMultisegLongPrompt(segments, plan.soundscape) };
}
