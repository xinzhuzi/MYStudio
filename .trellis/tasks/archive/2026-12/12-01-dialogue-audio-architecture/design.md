# 设计:应用台词通道与音频架构改造

Covers: R1 R2 R3 R4 R5 R6 R7 R8

## 方案总览

本任务只改**派发前的装配**与**落账时的分档**,不碰引擎图、工作流模板、TTS 产线与选声逻辑。数据流:

```
分镜行 lines ──┬─► chapter-voiceover.splitStoryboardSpeechLine / classifyDialogueChannel(唯一判定源)
               │      ├─► 选声层 parseStoryboardSpeech(只换切分规则,声线逻辑不动)
               │      └─► 提示词层 splitDialogueLines → { character(张嘴) | offscreen(画外角色声) | narrator }
               │             ├─► dialogueAudioPolicy / renderDialogue / 逐字自检清单(只取张嘴行)
               │             └─► shotDialogueChannels(张嘴/画外/旁白 行数)
分镜行 h3DescEn ─► resolveShotH3DescEn(来源哈希有效才用) ─► 提示词描述段(英文)
                         ▲
            ensureShotH3DescEn(缺/过期→aiManager.text 忠实翻译→updateStoryboard 落字段)
                         │
两个出视频入口 ─► storyboardH3DispatchIssues(同一判据)─► 组装 ─► 引擎 ─► landH3ShotVideo
                                                             └► resolveLandingAudioMix(按通道分档)
成片混音 shot-plan:mixed 档视频音量 = 张嘴镜 1.0 / 其他 0.35
```

## 关键决策与理由

| # | 决策 | 理由 |
| --- | --- | --- |
| D1 | 通道判定放进 `chapter-voiceover.ts`,H3 层只消费 | `.trellis/spec/frontend/editing-audio-subtitles.md`「Unified narrator predicate」规定两层共用这一个判定源、禁另立旁白集;10-11 已为同类分叉修过一次 |
| D2 | 通道只管「张不张嘴」,声线归属一律不动 | 库内选声侧已分对(`旁白（情绪）`=narrator、`(OS…)`=角色本人);改声线会动 TTS 指纹与全部存量绑定,风险大且无必要 |
| D3 | 两层共用一个「标签/正文」切分规则,全仓三处解析位点都收到它 | 现状三处正则副本(`h3-shot-prompt.ts:122`、`chapter-voiceover.ts:219`、`:237`),首章 S01/S07 两行已分歧;统一后选声层只多认「括注内含句读」这一种情况(库内仅此 2 行);只收两处漏一处=还是两套口径 |
| D4 | 派发门做成**入口级判据函数**,组装器保持纯函数、只读字段 | 照图片人审门范式(判据真源一处、每个出视频入口必调、新入口不调=bug);不在纯函数里抛门错,既有组装器测试零波及 |
| D5 | 英译物料=存盘顶层字段 `h3DescEn`,来源哈希绑定中文源 | 提示词内容取自存盘真源、可审计可手改(「提示词内容逐字取自真源」);来源指纹不哈希该字段,写它不标脏镜;放 `shotSemantics` 会进指纹,故不放 |
| D6 | 翻译一次即存,不在每次派发时重译 | 同一片原样重出=同片的前提是提示词稳定;存字段后派发是确定性的 |
| D7 | 翻译不可用/失败/含中文 → 拒绝派发 | F-17 让首章 42%(8/19)的镜头带乱序旁白;「做不到就跑不动」优于静默出废片 |
| D8 | 「张嘴+画外角色声」同镜直接拒绝派发 | 三档混音无法兼顾(片内声与外挂声线轨二选一);库内 0 镜,先拒绝、给出路(拆镜/改写为旁白),不为它造第四档 |
| D9 | 落账只在 `audioMix===undefined` 时自动分档 | 沿用 10-27 Q6 既有口径:用户已设任意值不覆写 |
| D10 | 生成硬约束只改代码侧清单 `voiceoverGuard`,不动手册正文 | 手册正文有锚句/标记块/行号活指针三重纪律;R8 先落代码侧(生成 prompt 的直接来源),手册同步另议 |
| D11 | `mixed` 档音量按「镜有没有张嘴台词」分 1.0/0.35 | 张嘴+旁白同镜(S15 类)需要片内台词全音量;信息来源用存盘 `h3AudioPolicy`(类型注释本就预留给「混音分档」) |

## 接口契约(首次产生处定义;实施时逐字一致)

### chapter-voiceover.ts(修改)

```ts
/** 两层共用的「标签/正文」切分(冒号后允许空正文 `(.*)`,实落口径与偏差原因见「通道判定规则·切分」第 1 步)。无标签(无冒号、超长、括注外含句读)= { text }。 */
export interface StoryboardSpeechLineSplit { label?: string; text: string }
export function splitStoryboardSpeechLine(line: string): StoryboardSpeechLineSplit;
/** 台词通道:on=张嘴(口型同步);off=画外(旁白·内心独白·画外人声,无人张嘴)。 */
export type DialogueChannel = "on" | "off";
export function classifyDialogueChannel(label: string): DialogueChannel;
/** 旁白声线行:标签(剥尾部括注后)是精确旁白标签,或以 V.S. 开头。提示词层据此分 narrator/offscreen。 */
export function isNarratorVoicedLabel(label: string): boolean;
```

`parseStoryboardSpeech`(同文件 :213-229)与 `assertStoryboardSpeech` 里的内联标签正则(:237)都改为用 `splitStoryboardSpeechLine` 取标签与正文;续行逻辑、空台词判定与身份校验不变。`isNarratorSpeaker`(精确匹配)保持不动——选声层继续用它;新增的三个函数与它同住一个文件,是同一判定族的扩展,不是第二套旁白集。空正文行(`标签：`后无正文)的通道语义归各层:选声层=占位(`EMPTY_SPEECH` 兜底念描述,依赖切分产出空正文);H3 层 `parseDialogueLines`=无标签旁白,narrator 文本取空串(不念标签、不进 `<d>`、政策 ambient)。

全仓「谁说话」标签解析位点(1201 Python 枚举,非测试件)共三处:`h3-shot-prompt.ts:122`、`chapter-voiceover.ts:219`、`chapter-voiceover.ts:237`——本任务把三处收到一个切分函数。`storyboard-table.ts:759`(`extractSpeech`)与 `script-precheck.ts:30` 也取首个冒号,但那是时长/语速精算的剥前缀,不判归属,不动。

### h3-shot-prompt.ts(修改)

```ts
export interface DialogueLine { speaker: string; text: string }   // 不变
export interface SplitDialogueLines {
  character: DialogueLine[];   // 张嘴行(语义收窄:不再含画外角色声行)
  offscreen: DialogueLine[];   // 新增:带角色名的画外行
  narrator: DialogueLine[];    // 旁白行(精确旁白标签、旁白（情绪）、V.S.、无冒号整行)
}
export function splitDialogueLines(lines?: string): SplitDialogueLines;
export function shotDialogueChannels(lines?: string): { on: number; offscreen: number; narrator: number };
```

`dialogueAudioPolicy`、`renderDialogue`、`extractPlannedDialogueTexts`、`externalNarratorSpokenText`、multiseg 分配**签名不变**;前四者经 `character`/`narrator` 自动得到新口径,无需改函数体。

### 类型(修改)

```ts
// apps/frontend/types/studio-storyboard-types.ts
export interface StoryboardH3DescEn {
  videoDesc: string;              // 英文画面描述(源=videoDesc,为空回退 prompt)
  action: string;                 // 英文动作(源=shotSemantics.action 或 actionIn+actionOut;源为空=空串)
  sourceSha256: string;           // sha256Text(JSON.stringify({ videoDesc, action })) 的中文源
  origin: "auto" | "manual";
  updatedAt: number;
}
// StoryboardItem 增: h3DescEn?: StoryboardH3DescEn;  (可选顶层字段,存量 undefined=缺)
```

### 新文件:`apps/frontend/lib/comfyui/h3/` 下的 `h3-desc-en.ts`

```ts
export function h3DescEnSourceTexts(shot: Pick<StoryboardItem,"videoDesc"|"prompt"|"shotSemantics">): { videoDesc: string; action: string };
export async function h3DescEnSourceSha256(shot: 同上): Promise<string>;              // = sha256Text(JSON.stringify(source))
export function resolveShotH3DescEn(shot: Pick<StoryboardItem,"videoDesc"|"prompt"|"shotSemantics"|"h3DescEn">): StoryboardH3DescEn | undefined;  // 仅当 sourceSha256 匹配当前源才返回
export function hasCjk(text: string): boolean;
export const H3_DESC_EN_SYSTEM_PROMPT: string;   // 见下「翻译提示词」
export function parseH3DescEnOutput(raw: string): { videoDesc: string; action: string };  // JSON 解析+非空+无中文,否则抛错
export interface EnsureShotH3DescEnDeps {
  translate: (shot: StoryboardItem) => Promise<string>;                 // 生产=aiManager.text;测试=桩
  persist: (shotId: string, value: StoryboardH3DescEn) => void;         // 生产=updateStoryboard
  now?: () => number;
}
export async function ensureShotH3DescEn(shot: StoryboardItem, deps: EnsureShotH3DescEnDeps): Promise<StoryboardItem>;
// resolveShotH3DescEn 有值→原样返回;否则 translate→parseH3DescEnOutput→算来源哈希→persist→返回带 h3DescEn 的 shot;任一步失败抛错(错误文案以「英文画面描述」开头)
```

### 新文件:`apps/frontend/lib/comfyui/h3/` 下的 `h3-dispatch-gate.ts`

```ts
export type H3DispatchGateShot = Pick<StoryboardItem,"id"|"index"|"lines"|"videoDesc"|"prompt"|"shotSemantics"|"h3DescEn">;
/** 空数组=放行。判据:①张嘴+画外角色声同镜 ②英译物料缺失或过期。 */
export function storyboardH3DispatchIssues(shot: H3DispatchGateShot): string[];
```

错误文案(逐字):
- ①`镜头 S07 同时有张嘴台词和画外角色声(2 行),成片混音无法兼顾——请把画外句拆到单独一镜,或改写为「旁白：」后重试`
- ②`镜头 S07 缺英文画面描述(片内会把中文描述念成旁白)——自动翻译未成功,请确认已配置文本模型后重试,或在该镜的 JSON 里手填 h3DescEn`

### 组装器(修改,只读取)

- `apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts`:`ShotH3WorkflowInput.shot` 的 `Pick` 增 `"h3DescEn"`;两处 `buildShotH3Prompt`/`buildShotH3RefPrompt` 调用前取 `const en = resolveShotH3DescEn(shot)`,`videoDesc: en?.videoDesc ?? description`、`action: en ? en.action : (semantics?.action || [actionIn, actionOut].join(" "))`。`MyShot` 节点的 `description` 桩值仍用中文 `description`(那是节点标签,不进提示词)。
- `apps/frontend/lib/comfyui/h3/h3-multiseg-video-workflow.ts:61-64`:同款取 `resolveShotH3DescEn(shot)`。

### 两个出视频入口(修改)

- `runStoryboardH3ShotVideoStep`:图片人审门之后、读首帧之前插入
  `const withEn = await ensureShotH3DescEn(latestShot, defaultEnsureDeps()); const issues = storyboardH3DispatchIssues(withEn); if (issues.length) throw new Error(issues[0]);` 并把后续组装用的 `shot` 换成 `withEn`。
- `openShotVideoWorkflowIntoCanvas`(`comfy-canvas-open-workflow.ts`):同位置插入,`issues` 非空走既有 `toast.error(issue); return;`。
- `defaultEnsureDeps()`:`translate` = `aiManager.text({ binding:{ agent:"universalAi" }, messages:[{role:"system",content:H3_DESC_EN_SYSTEM_PROMPT},{role:"user",content:`画面描述:${src.videoDesc}\n角色动作:${src.action || "(无)"}`}], temperature:0.2 })`,`!result.success || !result.text` 即抛;`persist` = `useStudioStore.getState().updateStoryboard(id,{ h3DescEn })`。放在 `h3-desc-en.ts` 会导致该文件依赖 store 与 aiManager——`ensureShotH3DescEn` 保持依赖注入,`defaultEnsureDeps` 落在 `apps/frontend/components/panels/studio/image-workflow/` 下的新文件 `h3-desc-en-runtime.ts`(新建),两入口共用。

### 落账(修改)

```ts
// apps/frontend/lib/comfyui/h3/h3-shot-landing.ts
export function resolveLandingAudioMix(
  storyboard: Pick<StoryboardItem,"lines"|"audioMix">,
  policy: string,
): "h3-baked" | "mixed" | undefined;
```

`landH3ShotVideo` 内把现行 `...(input.policy === "full" && storyboard.audioMix === undefined ? { audioMix: "h3-baked" as const } : {})` 换成 `...(resolveLandingAudioMix(storyboard, input.policy) ? { audioMix: resolveLandingAudioMix(storyboard, input.policy) } : {})`。

### 混音计划(修改)

```ts
// apps/frontend/lib/studio/remotion/shot-plan.ts
export interface RemotionShotPlanV1 { /* 既有字段 */ dialogueBaked?: boolean }
```

`compileRemotionShotPlan` 在 `visualKind === "video"` 且 `input.storyboard.h3AudioPolicy === "full"` 时写 `dialogueBaked: true`(否则不写键),并把它加进 `hashInput`;`projectStoryboardShotCompositionProps` 的视频音量改 `audioMix === "mixed" ? (plan.dialogueBaked ? 1 : H3_MIX_VOLUME) : 1`;计划校验段(:420 附近)接受 `dialogueBaked` 为布尔或 undefined。

### 分镜生成硬约束(修改)

`apps/frontend/lib/studio/storyboard-table.ts:102` 整行替换为:

> 角色台词保留 `角色名：台词内容`，通道记法照剧本原文逐字照录，有四种写法：张嘴台词=`角色名（情绪）：`；旁白/V.S.=`旁白：内容`（逐字照录，不另造旁白）；内心独白=`角色名（OS、情绪）：`（角色本人声线，画中无人张嘴）；画外人声=`角色名（画外音、情绪）：`。禁止把 OS/画外行写成不带标记的 `角色名（情绪）：`——应用据标签决定是否张嘴，漏记法会让画中人物张嘴念画外词。本场确无任何语音的纯视觉镜写 `无台词`（纯视觉段连续 ≤15 秒），禁止为凑字段编造旁白。

并在其后新增一行(数组新元素):

> 画面文字铁律（1201）：视频镜的画面内不得出现带字物件——匾额、告示、招牌、幌子、黑板、书信、碑文等一律写「素面无字」，或让其字面不入画；角色动作含书写时，机位避开字面（背拍、过肩或物件出画）。视频模型会把被点名的带字物件画成假字。

锚句「分镜配音硬约束」(:101)与其余各行不动,数组顺序不变。

## 通道判定规则(精确)

**切分**(`splitStoryboardSpeechLine`):

1. `m = /^([^：:]+)[：:](.*)$/.exec(line.trim())`;不中→`{ text: line }`。**实落口径(1201 主代理裁定 A 案)**:规划原写 `(.+)`,实落保留 `(.*)`。偏差原因:选声层 HEAD 既有 2 例产品行为钉子(`旁白：`空正文=念描述兜底、混合占位=抛「混合声音包含空白或占位台词」,`chapter-voiceover.test.ts`「ordered shot speech」两个 `it.each` 的空 token 变体)依赖切分产出空正文——改 `(.+)` 实跑即打红这 2 例,并让选声层对「旁白：」空正文从念描述退化成念标签。「一处切分」原则不受影响(切分仍只有 chapter-voiceover 一处);**空正文行的通道语义归各层解释**:H3 层 `parseDialogueLines` 对 `split.text === ""` 判无标签(`{ speaker: "", text: "", narrator: true }`——不当张嘴行、不念标签、不进 `<d>`、政策 ambient);选声层照旧占位兜底。
2. `candidate = m[1].trim()`;`candidate.length > 64`→`{ text: line }`。
3. `core = candidate.replace(TRAILING_PAREN_RE, "").trim()`,其中 `TRAILING_PAREN_RE = /[（(【\[][^（）()【】\[\]]*[)）\]】]\s*$/`(只剥**尾部一个**括注)。
4. `core` 含 `[。！？，“”「」]` 任一→`{ text: line }`;否则 `{ label: candidate, text: m[2].trim() }`。

**通道**(`classifyDialogueChannel`):

1. `core` 同上;`isNarratorSpeaker(candidate) || isNarratorSpeaker(core)`→`off`。
2. `label` 匹配 `/(?:^|[^A-Za-z])(?:O\.?S\.?|V\.?S\.?|V\.?O\.?|VO|VS)(?![A-Za-z])|转\s*OS|画外|内心|独白/`(拉丁词**区分大小写**、须词边界)→`off`。
3. 其余→`on`。

**提示词层三类**(`splitDialogueLines`):无标签→`narrator`;`on`→`character`;`off` 且 `isNarratorVoicedLabel(label)` 为真(剥尾部括注后是精确旁白标签,或以 `V.S.` 开头,正则 `/^V\.?S\.?/`)→`narrator`;其余 `off`→`offscreen`。

用例对照(取自 `research/regression-corpus.json`,82 行):

| 记法 | 例 | 通道 | 提示词层 |
| --- | --- | --- | --- |
| `角色名（情绪）` | `赵四（冷笑）` | on | character |
| `旁白` / `旁白（情绪）` | `旁白（平缓、贴画面）` | off | narrator |
| `V.S.（角色、情绪）` | `V.S.（老婆子、念叨）` | off | narrator |
| `角色名（OS、情绪）` | `晏燎（OS、涩）` | off | offscreen |
| `角色名（画外、情绪）` | `灰役（画外、失真）` | off | offscreen |
| 括注内含逗号 | `赵四（凶横；音量不高却笃定，字字砸实）` | on | character(标签=整串) |
| 括注外含逗号 | `风停了，他想：走吧` | — | narrator(无标签) |
| 拉丁词内 | `BOSS（怒）：` | on | character |
| 空正文 | `赵四：` | —(无标签) | narrator(文本空串,不念标签、不进 `<d>`) |

## 翻译提示词(逐字)

`H3_DESC_EN_SYSTEM_PROMPT`:

> 你是影视分镜的英文提示词译者。把给定的中文画面描述与角色动作逐句忠实译成英文:不增删信息,不改景别与运镜,保留锚点(人物、人数、位置、道具及其归属),不翻译台词;人名用拼音并保持前后一致。只输出 JSON 对象,形如 {"videoDesc":"…","action":"…"}。

`parseH3DescEnOutput`:JSON.parse 失败、缺键、`videoDesc` 为空、任一值 `hasCjk`(正则 `/[\u3400-\u9fff\uff00-\uffef]/`)→抛 `英文画面描述翻译产出不合规(非 JSON、为空或含中文)`。`action` 源为空时允许空串。

## 落账与混音规则(精确)

| 镜的通道构成(`shotDialogueChannels`) | 落账政策 | `audioMix`(未显式设过时) | 混音视频音量 |
| --- | --- | --- | --- |
| 有张嘴行,无旁白行 | full | `h3-baked` | 1.0(既有) |
| 有张嘴行,有旁白行 | full | `mixed` | **1.0**(dialogueBaked) |
| 无张嘴行,有旁白/画外角色声行 | ambient | `mixed` | 0.35 |
| 无台词 | ambient | 不写(缺省 tts-stack) | — |
| 任意,且 `audioMix !== undefined` | — | 不覆写 | 按既有规则 |

`resolveLandingAudioMix` 实现:`audioMix !== undefined`→`undefined`;`policy === "full"`→`narrator > 0 ? "mixed" : "h3-baked"`;否则→`narrator + offscreen > 0 ? "mixed" : undefined`。其中 `narrator`/`offscreen` 只计「正文非空且非占位」的行(占位集=`chapter-voiceover.isEmptySpeechPlaceholder`,即 EMPTY_SPEECH:`""`/`—`/`-`/`无`/`无台词`/`无对白`;1201 独立评审⑤——占位行与空正文「标签：」在提示词层归 narrator,按原始行数计会把无台词镜判成 mixed,与上表第 4 行及 PRD R6 冲突,故以表与 R6 为准收窄计数,拆行改取 `splitDialogueLines` 的正文)。

## 状态与异常路径

转移表见 PRD「派发与落账转移表」。异常路径逐条:

| 异常 | 行为 | 可观测点 |
| --- | --- | --- |
| 翻译调用失败/未配置模型 | 抛错,零引擎入队,`h3DescEn` 不写 | 入口错误文案含「英文画面描述」;批量把该镜计失败并继续下一镜(既有失败分类) |
| 翻译产出不合规 | 同上 | 同上 |
| 翻译成功但写库失败(`persist` 抛错) | 抛 `英文画面描述写入失败:<原因>`,零引擎调用 | 入口错误文案;`h3DescEn` 未写入 |
| 中文描述被改 | 物料判过期→下次派发重译(含 manual 来源,手改随之失效) | 派发日志记「重译」 |
| 张嘴+画外角色声同镜 | 抛错,零引擎入队 | 错误文案含「拆」 |
| 画布直开被拦 | toast 后 return,不上传、不开图 | toast 文案 |
| 批量中途某镜被拦 | 该镜记失败,继续其余镜 | 收尾 toast 的失败清单(既有) |

## 兼容与回滚

- 无 schema 迁移:`h3DescEn`、`dialogueBaked` 均为可选字段,存量 undefined=缺/否。
- 存量数据零改动:已出片的 19 镜 `audioMix` 已有值或不满足自动分档条件,落账规则只作用于新落片。
- 行为变化面(如实列):①库内 9,337 镜若经应用出视频,政策从 full 变 ambient(不再张嘴)——这是修复目标;②首章 S01/S07 两行在选声层的解析从「无标签旁白」变为「角色行」(只影响这两镜下次重建口播时的声线归属,不改存量);③`mixed` 档且存盘 `h3AudioPolicy=full` 的镜视频音量从 0.35 变 1.0(首章 S04/S08/S17 三镜;见 PRD Notes);④三采计划 `inputHash` 对 `h3AudioPolicy=full` 的视频镜会变一次(缓存重编一次)。
- 回滚点:每个任务独立提交;`splitDialogueLines` 的新返回形状向后兼容(保留 `character`/`narrator` 键),单独回滚 `offscreen` 的引入只需还原一个文件;派发门与英译是两个新文件,摘除即回到旧行为。

## 风险表

| 风险 | 缓解 |
| --- | --- |
| 自动英译改变构图语义(F-16:英文运镜语言不等价) | 提示词写死「不改景别与运镜、保留锚点」;译文是存盘字段可查可改;成片经子任务 B 的候选人审兜底 |
| 派发多一次模型调用(每镜首次) | 一次即存;失败即拦不发车;批量前可用同一函数预热(本任务不做预热 UI) |
| 通道判定误伤(角色名里含 `OS`/`VO` 等拉丁词) | 拉丁词须词边界且区分大小写;`regression-corpus.json` 82 行回归;新增记法漏认只会「少张嘴」不会「多张嘴」(失败方向安全) |
| 与在途任务撞面 | 开工前 T0 复查;共用件先落者先提交 |
| 全量门被他会话在途件打红 | 逐条对改动前基线,只认逐字一致(AC9) |

## 实弹方案(候选制,零碰在役)

- 为什么借首章的图:全库只有首章 19 张图过了图片人审(第二章 19 张未审,其余 4,122 章无图);按「未过人审的图不能出视频」的铁律,只能用这 19 张。
- 三支候选:①仅旁白镜——S12 的图+S12 现行台词行(`旁白：…`);②张嘴镜——S10 的图+S10 台词行;③画外角色声镜——S08 的图+测试专用台词行(`独孤剑尘（OS、低哑）：`+S08 原句;只存在于离线 runner 的内存对象,不写存盘)。首章已出片的这三镜,在役文件与存盘分片全程不碰。
- 通道:Win 引擎直投(不走应用落库),候选落 `IP/MA/three-artifacts/` 下本任务目录,不写 `store/`。
- 机器门:①③抽帧无人张嘴;②有口型动作;whisper 转写不含各自中文描述的原词;实物帧数=`snapH3LengthFrames(durationTarget)`(ffprobe `nb_frames`)。
- 提升禁令:候选一律不覆盖在役、不写存盘;用户看片认可后另令(且子任务 B 落地后须经人审提升)。
- GPU 账:3 掷×15–20 分钟。

## 不做

- 不做「张嘴+画外角色声」的第四档混音;不翻译 `shotSize/sound/voiceMood`;不改手册正文;不做英译预热的批量界面;不迁移存量存盘标签(U-A2);不做审片/候选落账(子任务 B)。
