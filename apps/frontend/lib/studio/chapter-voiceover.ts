import type { StoryboardItem, StoryboardSpeechUtterance } from "@/types/studio-storyboard-types";
import type { TtsSpeakerId } from "@/types/tts";
import type { StudioSourceIdentity } from "@/types/studio";

const NARRATOR_LABELS = new Set(["旁白", "vo", "画外音", "解说"]);
const EMPTY_SPEECH = new Set(["", "—", "-", "无", "无台词", "无对白"]);

/** 占位/空台词谓词(单一真源;12-01 独立评审⑤):两层判「这行有没有语音」共用上面
 *  EMPTY_SPEECH——H3 落账层据此不把 `无台词`/`—` 与空正文「标签：」算作有台词
 *  (无台词镜不写 audioMix,PRD R6),勿在别处另立占位集合。 */
export function isEmptySpeechPlaceholder(text: string): boolean {
  return EMPTY_SPEECH.has(text.trim());
}

/** 两层共用的「标签/正文」切分(12-01 R1,单一判定源的第一块地基)。
 * 规则(design「通道判定规则·切分」):首个冒号前的整串为标签候选(上限 64 字,
 * 允许尾部一个括注内含任意字符);剥尾部括注后的 core 含句读(。！？，“”「」)
 * =无标签旁白。无标签(无冒号、超长、括注外句读)= { text:整行 }。
 * 注:冒号后允许空正文(`(.*)`,与现行 parseStoryboardSpeech 口径一致)——
 * 「旁白：」+空 token 的占位台词兜底依赖它;design 字面 `(.+)` 会打破该口径,
 * 见实施档「已知实现偏差(预记)」。 */
export interface StoryboardSpeechLineSplit {
  label?: string;
  text: string;
}

const SPLIT_SPEECH_LINE_RE = /^([^：:]+)[：:](.*)$/;
const TRAILING_PAREN_RE = /[（(【\[][^（）()【】\[\]]*[)）\]】]\s*$/;
const SPEECH_PUNCT_RE = /[。！？，“”「」]/;
/** 标签字数上限(带括注整串;超出=无标签)。 */
const SPEECH_LABEL_MAX_CHARS = 64;

export function splitStoryboardSpeechLine(line: string): StoryboardSpeechLineSplit {
  const match = SPLIT_SPEECH_LINE_RE.exec(line.trim());
  if (!match) return { text: line };
  const candidate = match[1].trim();
  if (candidate.length > SPEECH_LABEL_MAX_CHARS) return { text: line };
  const core = candidate.replace(TRAILING_PAREN_RE, "").trim();
  if (SPEECH_PUNCT_RE.test(core)) return { text: line };
  return { label: candidate, text: match[2].trim() };
}

/** 台词通道:on=张嘴(口型同步);off=画外(旁白·内心独白·画外人声,无人张嘴)。
 * 规则(design「通道判定规则·通道」):①标签(剥尾部括注前后)是精确旁白标签→off;
 * ②标签含画外记法(OS/O.S./V.S./V.O./VO/VS,拉丁词区分大小写且须词边界;
 * 转OS/画外/内心/独白)→off;③其余=张嘴行。
 * 误伤方向安全:新记法漏认只会「多张嘴」不在本函数、错杀只会「少张嘴」。 */
export type DialogueChannel = "on" | "off";

/** 画外记法(拉丁词区分大小写、须词边界;中文词不限)。 */
const OFFSCREEN_MARKER_RE =
  /(?:^|[^A-Za-z])(?:O\.?S\.?|V\.?S\.?|V\.?O\.?|VO|VS)(?![A-Za-z])|转\s*OS|画外|内心|独白/;

export function classifyDialogueChannel(label: string): DialogueChannel {
  const candidate = label.trim();
  const core = candidate.replace(TRAILING_PAREN_RE, "").trim();
  if (isNarratorSpeaker(candidate) || isNarratorSpeaker(core)) return "off";
  if (OFFSCREEN_MARKER_RE.test(candidate)) return "off";
  return "on";
}

/** 内心独白记法(拉丁词区分大小写、须词边界;含「画外」字样的是画外人声,不算)。 */
const INNER_MONOLOGUE_RE = /(?:^|[^A-Za-z])(?:O\.?S\.?)(?![A-Za-z])|转\s*OS|内心|独白/;

/** 内心独白行(1201 用户裁定 U-A5「内心独白配音用旁白嗓子」):OS 记法=内心独白→
 *  旁白声线(narrator);「画外音/画外」记法=画外人声(另一角色在画外说话)→仍归角色本人。 */
export function isInnerMonologueLabel(label: string): boolean {
  const candidate = label.trim();
  if (/画外/.test(candidate)) return false;
  return INNER_MONOLOGUE_RE.test(candidate);
}

/** 旁白声线行(H3 提示词层分 narrator/offscreen 用,12-01 R1):标签剥尾部括注后
 * 是精确旁白标签(旁白/vo/画外音/解说),或以 V.S. 开头,或是内心独白(OS 记法,U-A5)。
 * off 通道内:本函数为真→narrator(旁白声线);为假→offscreen(画外角色声,声线仍走选声层)。 */
const NARRATOR_VOICED_PREFIX_RE = /^V\.?S\.?/;

export function isNarratorVoicedLabel(label: string): boolean {
  const candidate = label.trim();
  const core = candidate.replace(TRAILING_PAREN_RE, "").trim();
  return isNarratorSpeaker(candidate) || isNarratorSpeaker(core)
    || NARRATOR_VOICED_PREFIX_RE.test(candidate) || isInnerMonologueLabel(candidate);
}

export interface VoiceoverCharacterIdentity {
  characterId: string;
  name: string;
  aliases: string[];
}

export interface StoryboardVoiceoverInput extends StudioSourceIdentity {
  chapterId?: string;
  storyboardId: string;
  index: number;
  description: string;
  lines?: string;
  speechMode?: StoryboardItem["speechMode"];
  duration: number;
  emotion?: string;
  characters: VoiceoverCharacterIdentity[];
  /** 未注册说话人（群演等）兜底策略：narrator=归旁白音色，台词保留原说话人署名。缺省严格抛错。 */
  unknownSpeaker?: "narrator";
}

export interface StoryboardVoiceoverItem extends StudioSourceIdentity {
  speechMode?: "spoken";
  chapterId?: string;
  storyboardId: string;
  index: number;
  speaker: string;
  speakerId: TtsSpeakerId;
  line: string;
  ttsSpokenText: string;
  speechUtterances?: StoryboardSpeechUtterance[];
  lines?: string;
  speechSpeakerFallback?: "narrator";
  durationTarget: number;
  voiceStyle: string;
  requiresFixedVoice: true;
}

/** 静镜仍占一条计划，保留镜序/时长/来源，不制造说话人或口播。 */
export interface StoryboardSilentItem extends StudioSourceIdentity {
  chapterId?: string;
  storyboardId: string;
  index: number;
  speechMode: "none";
  lines?: string;
  durationTarget: number;
  speaker?: never;
  speakerId?: never;
  line?: never;
  ttsSpokenText?: never;
  speechUtterances?: never;
  speechSpeakerFallback?: never;
  voiceStyle?: never;
  requiresFixedVoice?: never;
}

export type StoryboardSpeechPlanItem = StoryboardVoiceoverItem | StoryboardSilentItem;

export interface ChapterVoiceoverAudit {
  passed: boolean;
  errors: string[];
  speakerIds: TtsSpeakerId[];
}

export interface ChapterVoiceoverAuditExpectation extends StudioSourceIdentity {
  chapterId?: string;
}

export function buildStoryboardVoiceoverItem(
  input: StoryboardVoiceoverInput & { speechMode: "none" },
): StoryboardSilentItem;
export function buildStoryboardVoiceoverItem(
  input: StoryboardVoiceoverInput & { speechMode?: "spoken" },
): StoryboardVoiceoverItem;
export function buildStoryboardVoiceoverItem(
  input: StoryboardVoiceoverInput,
): StoryboardSpeechPlanItem;
export function buildStoryboardVoiceoverItem(
  input: StoryboardVoiceoverInput,
): StoryboardSpeechPlanItem {
  // 有词输入尚未解析成 utterances；只在这里校验显式无词/非法模式。
  if (input.speechMode !== undefined && input.speechMode !== "spoken") assertStoryboardSpeech(input);
  if (input.speechMode === "none") {
    if (!Number.isFinite(input.duration) || input.duration <= 0) {
      throw new Error(`分镜 ${input.storyboardId} duration 必须为有限正数`);
    }
    return {
      ...normalizeSourceIdentity(input),
      ...(input.chapterId ? { chapterId: input.chapterId } : {}),
      storyboardId: input.storyboardId,
      index: input.index,
      speechMode: "none",
      lines: input.lines,
      durationTarget: input.duration,
    };
  }
  const parsed = parseStoryboardSpeech(input.lines, input.description);
  const speechUtterances = parsed.map((speech) => {
    let speakerId: TtsSpeakerId;
    try {
      speakerId = resolveCanonicalSpeakerId(speech.speaker, input.characters);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (input.unknownSpeaker === "narrator" && reason.includes("无法解析到角色资产")) speakerId = "narrator";
      else throw new Error(`分镜 ${input.storyboardId} speaker 解析失败: ${reason}`);
    }
    const text = normalizeTtsSpokenText(speech.line);
    if (!text) throw new Error(`分镜 ${input.storyboardId} 的口播文本为空`);
    return { speaker: speech.speaker, speakerId, text };
  });
  const speech = parsed[0];
  const speakerId = speechUtterances[0].speakerId;
  const ttsSpokenText = speechUtterances.map((part) => part.text).join(" ");

  return {
    ...normalizeSourceIdentity(input),
    ...(input.speechMode === "spoken" ? { speechMode: "spoken" as const } : {}),
    ...(input.chapterId ? { chapterId: input.chapterId } : {}),
    storyboardId: input.storyboardId,
    index: input.index,
    speaker: speech.speaker,
    speakerId,
    line: parsed.map((part) => part.line).join("\n"),
    speechUtterances,
    ...(input.unknownSpeaker ? { speechSpeakerFallback: input.unknownSpeaker } : {}),
    lines: input.lines,
    ttsSpokenText,
    durationTarget: resolveDurationTarget(input.duration, ttsSpokenText),
    voiceStyle: buildVoiceStyle(speakerId, input.emotion),
    requiresFixedVoice: true,
  };
}

/** 画外音记法后缀（角色名后的 OS / V.S. / V.O. / 画外音，含括号形态）——确定性归一，非模糊匹配。 */
const VOICEOVER_MARKER = String.raw`(?:O\.?S\.?|V\.?S\.?|V\.?O\.?|OS|VS|VO|画外音)`;
const VOICEOVER_SUFFIX_RE = new RegExp(
  String.raw`[\s(（\[【]*${VOICEOVER_MARKER}[\s)）\]】.]*$`,
  "i",
);

/** 情绪注记后缀（角色名后的「（凶横）/（低哑）」等 1-12 字括注，1029 耳感笔触约定）——
 * 剥注记得纯角色名；剥空/整段是括注则不成候选（防「（凶横）：」误当旁白）。 */
const MOOD_ANNOTATION_RE = /[（(【\[][^\s()（）【】\[\]]{1,12}[)）\]】]\s*$/;
export function stripMoodAnnotation(speaker: string): string {
  return speaker.trim().replace(MOOD_ANNOTATION_RE, "").trim();
}

export function isNarratorSpeaker(speaker: string): boolean {
  return NARRATOR_LABELS.has(speaker.trim().toLocaleLowerCase("zh-Hans-CN"));
}

export function resolveCanonicalSpeakerId(
  speaker: string,
  characters: VoiceoverCharacterIdentity[],
): TtsSpeakerId {
  const value = speaker.trim();
  if (isNarratorSpeaker(value)) {
    return "narrator";
  }
  // 1201 U-A5:内心独白(OS 记法)用旁白声线,不归角色本人;画外音记法仍归角色(下方)。
  if (isInnerMonologueLabel(value)) {
    return "narrator";
  }

  if (value.startsWith("character:")) {
    const characterId = value.slice("character:".length);
    const matches = characters.filter((character) => character.characterId === characterId);
    return requireUniqueCharacter(value, matches);
  }

  const voStripped = value.replace(VOICEOVER_SUFFIX_RE, "").trim();
  const candidates = [...new Set([value, voStripped, stripMoodAnnotation(voStripped)].filter(Boolean))];
  const nameMatches = characters.filter((character) =>
    candidates.includes(character.name.trim()),
  );
  if (nameMatches.length > 0) return requireUniqueCharacter(value, nameMatches);

  const aliasMatches = characters.filter((character) =>
    character.aliases.some((alias) => candidates.includes(alias.trim())),
  );
  return requireUniqueCharacter(value, aliasMatches);
}

export function auditChapterVoiceoverPlan(
  items: StoryboardSpeechPlanItem[],
  sourceStoryboardCount: number,
  expected: ChapterVoiceoverAuditExpectation = {},
): ChapterVoiceoverAudit {
  const errors: string[] = [];
  if (!(sourceStoryboardCount > 0)) errors.push("源分镜数量必须大于 0");
  if (items.length !== sourceStoryboardCount) {
    errors.push(`口播数量与源分镜不一致: ${items.length}/${sourceStoryboardCount}`);
  }

  const speakerIds = new Set<TtsSpeakerId>();
  for (const item of items) {
    const storyboardId = item.storyboardId;
    if (expected.chapterId && item.chapterId !== expected.chapterId) {
      errors.push(`分镜 ${item.storyboardId} chapterId 与期望不一致: ${item.chapterId ?? "缺失"}/${expected.chapterId}`);
    }
    if (expected.sourceId && item.sourceId !== expected.sourceId) {
      errors.push(`分镜 ${item.storyboardId} sourceId 与期望不一致: ${item.sourceId ?? "缺失"}/${expected.sourceId}`);
    }
    if (expected.revision !== undefined && item.revision !== expected.revision) {
      errors.push(`分镜 ${item.storyboardId} revision 与期望不一致: ${item.revision ?? "缺失"}/${expected.revision}`);
    }
    try {
      assertStoryboardSpeech({ speechMode: item.speechMode });
    } catch (error) {
      errors.push(`分镜 ${storyboardId} ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (item.speechMode === "none") {
      try { assertStoryboardSpeech(item); } catch (error) { errors.push(`分镜 ${item.storyboardId} ${error instanceof Error ? error.message : String(error)}`); }
      if (!Number.isFinite(item.durationTarget) || !(item.durationTarget > 0)) errors.push(`分镜 ${item.storyboardId} durationTarget 必须为有限正数`);
      continue;
    }
    const missing = [
      ["speaker", item.speaker],
      ["speakerId", item.speakerId],
      ["line", item.line],
      ["ttsSpokenText", item.ttsSpokenText],
      ["voiceStyle", item.voiceStyle],
    ].filter(([, value]) => !String(value ?? "").trim());
    if (missing.length > 0) {
      errors.push(
        `分镜 ${item.storyboardId} 缺少 ${missing.map(([field]) => field).join(", ")}`,
      );
    }
    if (!(item.durationTarget > 0)) {
      errors.push(`分镜 ${item.storyboardId} durationTarget 必须大于 0`);
    }
    if (item.requiresFixedVoice !== true) {
      errors.push(`分镜 ${storyboardId} requiresFixedVoice 必须为 true`);
    }
    if (item.speechUtterances) {
      if (item.speechUtterances[0]?.speakerId !== item.speakerId || item.speechUtterances[0]?.speaker !== item.speaker) errors.push(`分镜 ${item.storyboardId} 首个声音身份不匹配`);
      for (const part of item.speechUtterances) speakerIds.add(part.speakerId);
      if (missing.length === 0) {
        try { assertStoryboardSpeech(item); } catch (error) { errors.push(`分镜 ${item.storyboardId} ${error instanceof Error ? error.message : String(error)}`); }
      }
    } else if (item.speakerId) speakerIds.add(item.speakerId);
  }

  return {
    passed: errors.length === 0,
    errors,
    speakerIds: [...speakerIds].sort(),
  };
}

export function assertChapterVoiceoverPlan(
  items: StoryboardSpeechPlanItem[],
  sourceStoryboardCount: number,
  expected: ChapterVoiceoverAuditExpectation = {},
) {
  const audit = auditChapterVoiceoverPlan(items, sourceStoryboardCount, expected);
  if (!audit.passed) throw new Error(audit.errors.join("；"));
  return audit;
}

function normalizeSourceIdentity(identity: StudioSourceIdentity): StudioSourceIdentity {
  const sourceId = identity.sourceId?.trim();
  const revision = identity.revision;
  return {
    ...(sourceId ? { sourceId } : {}),
    ...(typeof revision === "number" && Number.isInteger(revision) && revision > 0 ? { revision } : {}),
  };
}

export function parseStoryboardSpeech(lines: string | undefined, description: string) {
  const raw = lines?.trim() ?? "";
  if (EMPTY_SPEECH.has(raw)) return [buildNarration(description)];
  const parts: { speaker: string; line: string }[] = [];
  for (const line of raw.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)) {
    // A label occupies the start of a line; colons in its body remain speech.
    // 12-01 R1:标签/正文切分收编到两层共用的 splitStoryboardSpeechLine
    // (续行、空台词判定与身份校验一字不动;唯一口径变化=括注内含句读也算标签,
    // 库内仅首章 S01/S07 两行,见 design 兼容②)。
    const split = splitStoryboardSpeechLine(line);
    if (split.label !== undefined) parts.push({ speaker: split.label, line: split.text });
    else if (parts.length) parts[parts.length - 1].line += ` ${split.text}`;
    else parts.push({ speaker: "旁白", line: split.text });
  }
  if (parts.length === 1 && EMPTY_SPEECH.has(parts[0].line)) return [buildNarration(description)];
  if (parts.length > 1 && parts.some((part) => EMPTY_SPEECH.has(part.line))) {
    throw new Error("混合声音包含空白或占位台词");
  }
  return parts;
}

/** 公开的持久化声音校验面；媒体只检查是否存在，不解析/读取媒体。 */
export type StoryboardSpeechValidationInput = Partial<Pick<StoryboardItem,
  "speechMode" | "lines" | "speaker" | "speakerId" | "line" | "ttsSpokenText"
  | "speechUtterances" | "speechSpeakerFallback" | "voiceStyle" | "requiresFixedVoice"
  | "ttsGenerationId" | "ttsBackend" | "ttsMocked" | "ttsWarning" | "ttsEmotionCapability"
  | "voiceProfileId" | "voiceReferenceAudioPath" | "voiceMatch"
>> & {
  audioRef?: unknown;
  ttsJob?: unknown;
  shotAudioBindings?: ReadonlyArray<{ role: string }>;
};

/** Validate persisted structured speech against original lines before any service call. */
export function assertStoryboardSpeech(input: StoryboardSpeechValidationInput, characters?: VoiceoverCharacterIdentity[]): void {
  if (input.speechMode !== undefined && input.speechMode !== "spoken" && input.speechMode !== "none") {
    throw new Error("speechMode 无效");
  }
  if (input.speechMode === "none") {
    const raw = input.lines?.trim() ?? "";
    const hasWords = !EMPTY_SPEECH.has(raw) && raw !== "无有词声";
    const textFields = [input.speaker, input.speakerId, input.line, input.ttsSpokenText, input.voiceStyle];
    const artifacts = [input.requiresFixedVoice, input.speechSpeakerFallback, input.audioRef, input.ttsJob,
      input.ttsGenerationId, input.ttsBackend, input.ttsMocked, input.ttsWarning, input.ttsEmotionCapability,
      input.voiceProfileId, input.voiceReferenceAudioPath, input.voiceMatch];
    if (hasWords || textFields.some((value) => Boolean(value?.trim()))
      || (input.speechUtterances !== undefined && (!Array.isArray(input.speechUtterances) || input.speechUtterances.length > 0))
      || input.shotAudioBindings?.some((binding) => binding.role === "voice")
      || artifacts.some((value) => value !== undefined)) {
      throw new Error("显式无有词声分镜与词句、说话人或配音产物矛盾");
    }
    return;
  }
  const parts = input.speechUtterances;
  // 12-01 R1:「行有标签」判定收编到两层共用的 splitStoryboardSpeechLine(逐行判,
  // 与 parseStoryboardSpeech 同一切分口径,不再维护第二份内联正则)。
  const hasLabelledLine = (input.lines ?? "")
    .split(/\r?\n/)
    .some((value) => splitStoryboardSpeechLine(value.trim()).label !== undefined);
  const raw = input.lines?.trim() && hasLabelledLine ? parseStoryboardSpeech(input.lines, input.ttsSpokenText ?? "") : undefined;
  if (parts === undefined) {
    if (raw && raw.length > 1) throw new Error("混合声音缺少 speechUtterances");
    if (raw && characters) {
      const canonical = resolveCanonicalSpeakerId(raw[0].speaker, characters);
      // narrator 代读形态(1029 存量主形态):镜 speaker 字段就是该角色、speakerId 走
      // narrator 通道(配音经 tts.json 档案而非 speakerId 选声)——标签与镜字段
      // 指向同一角色即视为一致;仅当两边各指不同角色才算不匹配。
      const fieldCanonical = input.speaker?.trim()
        ? resolveCanonicalSpeakerId(input.speaker, characters)
        : undefined;
      if (canonical !== input.speakerId && canonical !== fieldCanonical) {
        throw new Error("声音 speakerId 与原始标签不匹配");
      }
    }
    return;
  }
  if (!Array.isArray(parts) || !parts.length || parts.some((part) => !part.text?.trim() || !part.speaker?.trim() || !/^(narrator|character:.+)$/.test(part.speakerId))) throw new Error("speechUtterances 无效");
  if (parts[0].speakerId !== input.speakerId || parts[0].speaker !== input.speaker) throw new Error("首个声音 speakerId 不匹配");
  if (parts.map((part) => part.text).join(" ") !== input.ttsSpokenText) throw new Error("speechUtterances 文本不匹配");
  if (raw && (raw.length !== parts.length || raw.some((part, i) => part.speaker !== parts[i].speaker || normalizeTtsSpokenText(part.line) !== parts[i].text))) throw new Error("speechUtterances 与原始声音顺序/文本不匹配");
  for (const part of parts) {
    if (characters) {
      let canonical: TtsSpeakerId;
      try { canonical = resolveCanonicalSpeakerId(part.speaker, characters); }
      catch (error) {
        if (input.speechSpeakerFallback === "narrator" && error instanceof Error && error.message.includes("无法解析到角色资产")) canonical = "narrator";
        else throw error;
      }
      // 1201 U-A5 存量兼容:内心独白(OS 记法)新规归 narrator,但存量落库 speakerId=角色本人
      // (全库 7,276 镜,不迁移、下次重建口播自然切换)——校验器对内心独白行接受两种身份,
      // 不强制按新规则重算,否则存量章节口播审计全红。
      const legacyAccepted = isInnerMonologueLabel(part.speaker) && part.speakerId !== "narrator"
        && (() => { try { return resolveCanonicalSpeakerId(stripMonologueMarker(part.speaker), characters) === part.speakerId; } catch { return false; } })();
      if (canonical !== part.speakerId && !legacyAccepted) throw new Error("声音 speakerId 与原始标签不匹配");
    }
    if (isNarratorSpeaker(part.speaker) && part.speakerId !== "narrator") throw new Error("旁白身份不匹配");
    // 内心独白行归 narrator 是 U-A5 的显式规则,不是「角色隐式归旁白」
    if (!isNarratorSpeaker(part.speaker) && !isInnerMonologueLabel(part.speaker) && part.speakerId === "narrator" && input.speechSpeakerFallback !== "narrator") throw new Error("角色身份不能隐式归旁白");
  }
}

/** 剥掉内心独白记法,还原成角色名标签(仅供存量兼容校验:按旧规则解析存量 speakerId)。 */
function stripMonologueMarker(label: string): string {
  return label
    .replace(TRAILING_PAREN_RE, (paren) => paren.replace(/OS|O\.S\.|转\s*OS|内心|独白/g, "").replace(/[、,，]\s*$/, ""))
    .replace(/(?:\s*)(?:OS|O\.S\.)(?=\s*$)/, "")
    .trim();
}

function buildNarration(description: string) {
  const compact = description.replace(/\s+/g, " ").trim();
  if (!compact) throw new Error("无对白分镜缺少可生成旁白的画面描述");
  const sentence = compact.match(/^.{1,48}?[。！？]/)?.[0] ?? compact.slice(0, 48);
  return {
    speaker: "旁白",
    line: /[。！？]$/.test(sentence) ? sentence : `${sentence}。`,
  };
}

/** 10-11 音频分工:导出复用——外挂旁白拆行(externalNarratorSpokenText)与
 * 本文件共用同一规整口径(剥离 markdown 记号/舞台指示括注/折叠空白)。 */
export function normalizeTtsSpokenText(line: string) {
  return line
    .replace(/[`*_#]/g, "")
    .replace(/[\[【][^\]】]*(?:动作|画面|音效|字幕|提示)[^\]】]*[\]】]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveDurationTarget(duration: number, spokenText: string) {
  const sourceDuration = Number.isFinite(duration) ? duration : 0;
  if (sourceDuration > 0) return sourceDuration;
  return Math.max(Math.ceil(spokenText.length / 4) + 0.4, 1);
}

function buildVoiceStyle(speakerId: TtsSpeakerId, emotion?: string) {
  const mood = emotion?.trim() || "克制自然";
  if (speakerId === "narrator") {
    return `电影级中文旁白，${mood}，厚重克制，停顿自然。`;
  }
  return `中文角色对白，${mood}，贴合人物身份，停顿自然。`;
}

function requireUniqueCharacter(
  speaker: string,
  matches: VoiceoverCharacterIdentity[],
): TtsSpeakerId {
  if (matches.length === 0) {
    throw new Error(`speaker 无法解析到角色资产: ${speaker}`);
  }
  if (matches.length > 1) {
    throw new Error(
      `speaker 对应多个角色资产: ${speaker} -> ${matches
        .map((character) => character.characterId)
        .join(", ")}`,
    );
  }
  return `character:${matches[0]!.characterId}`;
}
