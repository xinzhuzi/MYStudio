/**
 * 说话人修复器(1220)的库——任务 11-29-three-artifacts-ingest 的余项:先不入的 18 章 + 库内原有 4 章。
 *
 * 命令行入口 three_artifacts_speaker_fix_1220.ts 只做三件事:读环境变量与盘、调应用的路径解析、把应用侧能力注入这里。
 * 判断与写入阶段都在本文件,每道保险都能在系统临时目录里用测试证明(同目录 .test.ts)。
 *
 * 病因(1220 取证,见 IP/MA/three-artifacts/ingest-1220/hold-fix/diag*.json):
 *   ① 量产时在待导入区的角色表里补过说话人,库里的角色表没同步(2103/2469/4115,库内的 1641)——行里的 speakerId 指向
 *      角色表里没有的编号,应用自己的口播校验 assertStoryboardSpeech 报「声音 speakerId 与原始标签不匹配」。
 *   ② 分镜表台词标签写的是「晏燎」,本章角色表登记的是「少年晏燎」等变体、或名字被写坏(3923 整表带「台词:」前缀),
 *      应用解析不到,按「未注册说话人」兜底成旁白声线——主角台词配成旁白。
 *   ③ 少数台词标签的括注超过应用规定的 12 字(应用只剥 1–12 字的括注),同样解析不到。
 *   ④ 库内的 1451/1857/2030:内心独白行(OS 记法)还记成角色本人或一个叫「OS」的假角色;应用 1201 起把内心独白归旁白
 *      声线,这两种写法的旧行过不了校验。
 *
 * 做什么(规格 = 一份 JSON,逐章写明改动;本库逐条核对前提后才动手):
 *   角色表(章节域 entity-extractions,一片一章):
 *     appendStaging  把待导入区角色表比库内多出来的条目原样补上(库内每一条都得在待导入区里、逐字相同;补上之后整表
 *                    照待导入区原样);
 *     alias           给指定编号的条目加别名(标签与登记名对不上、括注超长这两类都走它);
 *     append          补一条新条目(编号、名字都不得与现有条目撞);
 *     rename          把写坏的名字改对(只改 name,编号不动——分镜行的关联资产引用的是编号);
 *     note            只改一条条目的备注(1222 第六份规格:第四份补的条目,备注写成了修复流程,而应用选声时拿它当角色设定);
 *                    现值必须与规格写的旧备注逐字相同,不等即拒;现值已是新备注记「已做过」(幂等)。from 写空串 = 这一条现在没有备注(1223)。
 *     drop            删掉一条抽取残片(1223 第八份规格:名字是从分镜「人物行」的括注里切出来的括号残片或重名残片,
 *                    无台词、无引用):现名必须等于规格写的 from,不等即拒;编号已不在表里记「已做过」(幂等)。
 *                    修复器自己拦两种悬空(1223 第八份评审补):被删条目在本章分镜里有台词指向它 → 拒;角色表改完之后分镜行 assetIds 里
 *                    出现修前没有的悬空编号 → 整章拒。不与 appendStaging 同章混用(整表照待导入区会把删掉的条目带回来)。
 *     aliasEdit       场景/道具条目(不是角色)的别名整修(1223 备注统一:第 617 章场景别名的括号残片):要删的别名必须都在、
 *                    要加的不能已在;删掉的位置上补上要加的;都做过记「已做过」。只动别名数组,不碰角色表与行。
 *     clearNote       清空一条条目的备注(1223 第九份规格:备注整句不是人物设定——量产的存根占位话、分镜取舍台账、新人物清单——
 *                    本章又没有台词标签可换):现值必须与规格写的旧备注逐字相同,不等即拒;没有备注 = 已做过(幂等)。
 *                    去掉的是 note 这个键本身,不写成空串:应用自己写空备注时就不带这个键(entity-extraction.ts)。
 *     listNote       改一条场景/道具条目的备注(1223 备注·三张表统一:场景写环境特征、道具写外观用途,各一句话):
 *                    现值必须与规格写的旧备注逐字相同,不等即拒;已是新备注记「已做过」。from 写空串 = 这一条现在没有备注;
 *                    to 写空串 = 不写备注(去掉 note 键)。只动备注,不碰编号、名字、别名与行。
 *     只增、只补别名、只改名、只改备注、只清备注、只删残片;不改编号。完整性检查里「别名与别人的名字撞」不把「别名与自己的名字相同」
 *     算撞(应用解析说话人先按名字命中,自己的名字作自己的别名不碍唯一——第八份规格改名后的第 1398 章陈英就是这样)。
 *   行(口播重算):以在役(或待导入区)分镜表文本为准,经应用自己的 parseStoryboardTable + toStoryboardItems 重算一遍
 *     (入参照应用生成分镜表的那一段:角色表 = 修后的本章角色表;章身份与 sourceScript 与原有行对齐;unknownSpeaker 传
 *     "narrator"),然后**只把说话人编号(speakerId 与每段声音的 speakerId)换到原有行上**,其余字段一律保持原值——
 *     画面、动作、关联资产不动,量产精修过的配音演绎说明(voiceStyle)也不动(应用通式重算出来的是一句套话)。
 *     库内的行上有任何产出(图/视频/配音)就不许重算。
 *     rows=keep 的章只修角色表、行不动(修完必须过校验;角色身份清单没变的章——只改了备注——过不了,是现有的行本来就不合格,
 *     不怪规格,也不让过)。
 *     rows=noteOnly 的章(1223 第九份规格)只许做 note / clearNote / listNote:不读分镜分片、不跑口播校验——角色身份清单(编号、名字、别名)没变,
 *     行与本次改动无关;试制章的分镜分片不止一片、行本来就不合格,keep 走不通的就用它。分镜分片一个字节不碰(只规划角色表这一片),
 *     写后复核记下它们的片名,换清单之后必须原样还在、不在换名对里。
 *     rows=styleLead 的章(1221 第五份规格)不重算,只把点名行的演绎说明开头由「中文画外配音/中文角色对白」换成
 *     「中文旁白配音」(应用认定走旁白声线的行:内心独白、旁白标签、V.S.;后面的精修演绎文字与其余键不动);点名行必须无产出、
 *     都是旁白声线、首段是旁白声线行,点名的行集合必须等于按同一规则对**本章现库**算出的集合,否则整章拒(见 restyleStyleLead;
 *     只核规格里有的章——规格与整个存盘对不对得上,由执行脚本把关:脚本现跑一遍生成器,与规格逐字节对拍)。
 *     角色表没有改动的 styleLead 章,角色表不写也不核完整性(库里原有的别名撞名不挡这一类章)。
 *   待导入的章(rows=importOverlay):库里还没有这一章的剧本条目与分镜分片;本库把重算后的四个源文件落到覆盖件目录,
 *     之后仍由主导入器 three_artifacts_ingest_1129.ts 以覆盖件目录为 staging 入库(本库不碰那一步)。
 *
 * 写入方式:改过的角色表/分镜行交应用规划器 planStudioWorkflowShards 切分命名,落成新名字的分片;清单按位换名
 * (退役的旧片名换成新片名,其余条目逐条不动、位置不变,chapterIndex/activeChapterId/version 不变);换清单之后把退役的
 * 旧分片**挪**进 <项目目录>/backups/store/shard-trash/<批次>-<时间>/(应用清孤儿的同一去处,不删)。登记数不变。
 *
 * 写入路径的保险与主导入器 three_artifacts_ingest_1129 同款——取同一个排它锁、查在驾、写前快照校验、原子写、写前清单留底、
 * 只写新名、逐字节比对、撤回,用的就是那边导出的同一批函数。清单换上之前任何一步中止,都把本次新写的分片撤掉
 * (本次建的留底一并收走),存盘回到写前;换上之后出错不撤、也不再动存盘,报告与错误消息里写清现场和回退办法
 * (recovery.steps:旧片挪回存盘 → 清单原子换回 → 新片挪走,任何一步之后都不出现「登记了、文件不在」)。
 *
 * 被信号打断 / 被强杀(命令行入口的文件头指向这一节。1220 在克隆存盘上对命令行入口实测:vite-node 6.0.0、node 26.13.0,
 * 给整组进程发信号;标「实测」的见过输出,没标的是按代码或脚本读出来的路径、或同目录 .test.ts 里有测试):
 *   入口与本库都不拦信号(不注册信号处理),也没有「收到信号就撤回」这条路——写盘流程全程同步。
 *   - SIGINT / SIGTERM:进程不一定当场退;就算当场死在写盘途中,现场同下面强杀的现场。实测有三种结果:
 *       · 落在启动阶段(还没进写盘流程):当场退出(退出码 130 / 143),什么都还没写;
 *       · 正好打在查在驾的子进程 ps 上:ps 被打死,报「失败: Command failed: ps -axo pid=,command=」,走出错路径——清单换上之前
 *         撤回本次新写的片、存盘回到写前,锁照常放掉(实测:起点那一次连报告都没落,写第一片之前那一次报告 writePhase=aborted;
 *         换清单之前那一次是同一条路径,测试里用「探针自己抛错」证);
 *       · 落在别的时刻:流程没有被打断,整批照常写完并复核通过、锁已放、最终报告照常落盘,进程随后才以信号退出。
 *     所以按了 Ctrl-C 不要看退出码下结论,更不要再跑一批:看报告的 writePhase,再跑 store_snapshot_guard.py audit。
 *   - kill -9、断电、重启、被系统杀掉:这才是强杀现场,收尾路径(放锁、落最终报告)不会执行;清单与分片本身不会是半截的
 *     (临时文件 + fsync + 改名;断电之后盘上到底怎样,以下面第 5 步的 audit 为准)。会留下:锁目录
 *     <项目目录>/backups/store/three-artifacts-ingest.lock(持有人进程已结束)、写前清单留底、报告停在 writePhase=planned——
 *     它的 plan 里已经有这一批的分片名(pairs、newShards)与回收夹位置(trashDir)(实测);盘上按被杀时刻是下面三种之一
 *     (N = 报告 plan.pairs 的条数;1220 实测那一批是 22):
 *       A 换清单之前(写新片途中,或新片写完还没换):清单仍是写前那份;存盘里有 0–N 片写完、未登记的新片,可能有一个
 *         .tmp-ingest-<进程号> 临时件(不以 .json 结尾,守卫 audit 看不见它)(实测:0–22 片)。
 *       B 换清单之后、旧片没挪完:清单已是换后那份(登记新片名,新片都在);退役的旧片还有最多 N 片留在存盘里当未登记件,
 *         已挪走的在报告 plan.trashDir(这个窗口只有挪文件那一瞬,采样没碰上;把现场 C 的旧片挪回去还原之后实测)。
 *       C 旧片挪完之后(复核途中):存盘已是终态、自洽,只差复核与收尾(实测)。
 *     三种现场里登记的分片都在盘上,应用读得到;A、B 是「登记数 ≠ 盘上数」。
 *   清理办法(应用保持退出):
 *     1. 确认没有写入器在跑(ps 里没有 three_artifacts_),锁目录里持有人文件记的进程号已不在,再删掉这个锁目录——不删,
 *        重跑报「排它锁被占」,在写任何东西之前就中止(实测);
 *     2. 看清单换上没有:报告 plan.newShards 里的名字是否都已登记在 <存盘目录>/manifest.json 里;
 *     3. 现场 A(没换上):重跑同一份规格即可,新片逐字节相同就复用并登记(实测:6 片复用、新写 16 片;22 片全复用、新写 0;
 *        都复核通过)。要把存盘先清干净也行:把 plan.newShards 的新片挪进 <项目目录>/backups/store/shard-trash/<时间戳>/
 *        (保留 chapters/… 相对路径);.tmp-ingest-* 重跑不会收,用 find <存盘目录> -name '*.tmp-ingest-*' 找出来一并挪走;
 *     4. 现场 B / C(已换上):不能照搬主导入器那句「清单已换上 = 分片齐全、存盘自洽,重跑同一批即可」——本工具是换名,
 *        旧片还在盘上。重跑同一份规格只报「无事可做:…换名 0 对」(退出码 0),不会去收旧片,守卫 audit 一直报
 *        「盘上有但未登记」(实测)。做法:把报告 plan.pairs[].retire 列的旧片名逐个看,还在 <存盘目录> 下的挪进报告
 *        plan.trashDir(保留 chapters/… 相对路径,不删)——实测 22 片挪完 audit 一致,speakerfix_verify_1220.py ok。
 *        重跑的报告要换一个路径,别盖掉被杀那次的报告;盖掉了也不要紧:旧片名就是写前清单留底里有、现行清单里没有的那些名字;
 *     5. 跑 python3 apps/build/scripts/store_snapshot_guard.py audit --root <项目目录>,登记数 = 盘上数之后再启动应用。修复结果用
 *        IP/MA/three-artifacts/tools/speakerfix_verify_1220.py 核:报告用实际换成的那一次的(被杀那次停在 planned 也能核,实测),
 *        --trash-dir 给它的 plan.trashDir。
 *     真库脚本 IP/MA/three-artifacts/tools/speakerfix_real_1220.sh 被杀在第 3 步(实写)时不要从头重跑:现场 A、B 下它第 0 步的
 *     guard_audit 过不了;现场 B、C 下第 3 步重跑只得「无事可做」,过不了它自己的 expect_json。按上面清完之后,现场 A 手工重跑
 *     第 3 步那条命令(拿到 verified 的报告再往下走),现场 B、C 直接从第 4 步接着做。
 *
 * 本文件导入应用的三个口播纯函数(校验、旁白声线判定)用于核对;分镜表解析、行生成、规划器由入口注入。
 */
import fs from "node:fs";
import path from "node:path";
import { assertStoryboardSpeech, isNarratorVoicedLabel, type VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";
import { buildRegenerateRows, type AppParseStoryboardTable, type AppToStoryboardItems } from "./three_artifacts_vol1_restore_1220.lib";
import {
  AWD,
  MAX_CHAPTER_NUMBER,
  SB,
  SOURCE_FILES,
  acquireIngestLock,
  buildChapterWorkItems,
  chapterIdOf,
  checkSnapshotInPlace,
  inspectPlannedTargets,
  itemsOfShardContent,
  keepManifestBackup,
  manifestUnchanged,
  reportPathInsideStore,
  rollbackCreatedShards,
  sha256Hex,
  volOf,
  writeAtomicSync,
  type IngestLock,
  type Manifest,
  type ManifestBackupInfo,
  type PlannedFile,
  type Row,
  type SnapshotCheck,
  type SourceFileName,
  type WritePhase,
} from "./three_artifacts_ingest_1129.lib";

export { DEFAULT_SNAPSHOT_ROOT, REAL_PROJECT_DIR, checkStoreDir, makeAppRunningChecker, resolveIsRealProject } from "./three_artifacts_ingest_1129.lib";

// ---------- 常量 ----------

/** 角色表的分片域(片名里的那一段)与清单里的域键。 */
export const ENTITY = "entity-extractions";
export const DOMAIN_ENTITY = "entityExtractions";
/** 待导入区章目录里主导入器要读的实体表文件名。 */
export const STAGING_ENTITIES_FILE = "entities.json";

/**
 * 说话人身份的键:重算时只换这两个键(说话人编号 + 每段声音的编号)。其余口播键——尤其是量产精修过的 voiceStyle
 * (量产时每章一份 voicestyle.json,逐行写进去的演绎说明)——一律保持原值:应用通式生成的 voiceStyle 只是
 * 「中文角色对白，…」一句套话(1220 实测 22 章每一行都不同),拿它盖掉等于丢掉量产的精修成果。
 */
export const SPEAKER_KEYS: readonly string[] = ["speakerId", "speechUtterances"];
/**
 * 带产出的键:库内的行上有任何一项非空,就不许重算——口播字段一改就对不上已有产出;
 * 应用自己的分镜表保存在这种章会拒绝整章重建(storyboard-table-save-plan.ts 护栏 b、c)。
 */
export const OUTPUT_KEYS: readonly string[] = [
  "mediaRef", "audioRef", "imageWorkflowId", "imageWorkflowNodeId", "ttsGenerationId", "ttsBackend", "ttsJob",
  "ttsMocked", "ttsWarning", "voiceProfileId", "voiceReferenceAudioPath", "voiceMatch", "shotAudioBindings",
  "assetBindings", "continuityState", "orderedReferenceManifest",
];

/**
 * 演绎说明开头的风格族(1221 第五份规格):旁白声线的内心独白行,开头该是「中文旁白配音」(与声线一致,
 * 也与量产里这一类行的多数写法一致)。rows=styleLead 只把下面这两种开头换掉,后面的精修演绎文字逐字不动。
 */
export const STYLE_LEAD_NARRATION = "中文旁白配音";
export const STYLE_LEADS_SWAP: readonly string[] = ["中文画外配音", "中文角色对白"];
// 章目录至少三位、不补到四位(chapter-006、chapter-068、chapter-1038);原先写死四位,1000 以前的章全被当成「形态不对」拒掉。
const SHARD_NAME_RE = /^chapters\/(chapter-\d{3,})\/(entity-extractions|storyboards)-\d{3}-[0-9a-f]+\.json$/;
const ENTITY_ID_RE = /^(char|scene|prop)[-_]/;

// ---------- 类型 ----------

export interface EntityCharacter { characterId: string; name: string; aliases: string[]; note?: string; [key: string]: unknown }
export type EntityTable = Record<string, unknown>;

export type TableFix =
  /** 把待导入区角色表比库内多出来的条目原样补上 */
  | { kind: "appendStaging" }
  /** 给指定编号的条目加别名 */
  | { kind: "alias"; characterId: string; add: string[] }
  /** 补一条新条目 */
  | { kind: "append"; characterId: string; name: string; aliases: string[]; note?: string }
  /** 把写坏的名字改对(只改 name) */
  | { kind: "rename"; characterId: string; from: string; to: string }
  /** 只改一条条目的备注(1222 第六份规格):现值必须等于 from,已是 to 记「已做过」;from 为空串 = 这一条现在没有备注(1223) */
  | { kind: "note"; characterId: string; from: string; to: string }
  /** 删掉一条抽取残片(1223 第八份规格):现名须等于 from;编号已不在表里 = 已做过(幂等) */
  | { kind: "drop"; characterId: string; from: string }
  /** 场景/道具条目的别名整修(1223 备注统一):要删的别名必须都在、要加的不能已在;删掉的位置上补上要加的;都做过 = 已做过 */
  | { kind: "aliasEdit"; list: "scenes" | "props"; entityId: string; remove: string[]; add: string[] }
  /** 改一条场景/道具条目的备注(1223 备注·三张表统一):现值必须等于 from,已是 to 记「已做过」;from 为空串 = 这一条现在没有备注;to 为空串 = 不写备注(去掉 note 键) */
  | { kind: "listNote"; list: "scenes" | "props"; entityId: string; from: string; to: string }
  /** 清空一条条目的备注(1223 第九份规格):现值须等于 from;没有备注 = 已做过(幂等) */
  | { kind: "clearNote"; characterId: string; from: string };

/**
 * 行怎么处理:
 *   keep            只修角色表,库内的行不动(修完必须过校验;角色身份清单没变的章过不了 = 现有的行本来就不合格);
 *   recomputeStore  重算口播字段,换掉库里这一章的分镜分片(行上不得有任何产出);
 *   importOverlay   库里还没有这一章:重算后的源文件落到覆盖件目录,之后由主导入器入库;
 *   styleLead       (1221 第五份规格)只换点名行的演绎说明开头(见 STYLE_LEADS_SWAP),行上别的键一律不动。
 *   noteOnly        (1223 第九份规格)只做 note / clearNote / listNote:不读行、不跑校验,分镜分片一个字节不碰。
 */
export type RowsAction = "keep" | "recomputeStore" | "importOverlay" | "styleLead" | "noteOnly";
/** styleLead 点名的一行:行号,与写规格时这一行 voiceStyle 的开头(写的时候不是它就拒,防规格过期)。 */
export interface StyleRowSpec { index: number; from: string }
export interface ChapterSpec { n: number; tableFixes: TableFix[]; rows: RowsAction; styleRows?: StyleRowSpec[] }
export interface FixSpec {
  chapters: ChapterSpec[];
  /** 可选:生成规格时所读清单的 sha256(第五份规格 B 起写)。实写前核一次,防「规格不是对这份存盘生成的」。 */
  manifestSha256?: string;
}

// ---------- 小工具 ----------

/** 稳定序列化(键按字母序):比对两份数据是否相同用,不拿来落盘。 */
function stable(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? String(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function recordString(item: unknown, field: string): string | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const value = (item as Record<string, unknown>)[field];
  return typeof value === "string" ? value : null;
}

function readJsonFile(file: string, what: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(`${what} 读不了(${file}):${errorText(error)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${what} 不是合法 JSON(${file}):${errorText(error)}`);
  }
}

/** 存盘目录下的分片数(根层的 manifest.json 不算;守卫 audit 的「盘上数」同口径)。 */
export function countStoreJsonFiles(targetDir: string): number {
  let count = 0;
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".json") && full !== path.join(targetDir, "manifest.json")) count += 1;
    }
  };
  walk(targetDir);
  return count;
}

// ---------- 规格 ----------

function nonEmptyString(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${what} 必须是非空字符串`);
  return value;
}

function parseTableFix(raw: unknown, n: number, position: number): TableFix {
  const what = `修复规格第 ${n} 章第 ${position + 1} 条角色表改动`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${what} 不是对象`);
  const record = raw as Record<string, unknown>;
  const kind = record.kind;
  if (kind === "appendStaging") return { kind };
  if (kind === "alias") {
    if (!Array.isArray(record.add) || record.add.length === 0) throw new Error(`${what}(alias) 的 add 必须是非空数组`);
    return { kind, characterId: nonEmptyString(record.characterId, `${what} 的 characterId`), add: record.add.map((alias) => nonEmptyString(alias, `${what} 的别名`)) };
  }
  if (kind === "append") {
    if (record.aliases !== undefined && !Array.isArray(record.aliases)) throw new Error(`${what}(append) 的 aliases 必须是数组`);
    if (record.note !== undefined && typeof record.note !== "string") throw new Error(`${what}(append) 的 note 必须是字符串`);
    return {
      kind,
      characterId: nonEmptyString(record.characterId, `${what} 的 characterId`),
      name: nonEmptyString(record.name, `${what} 的 name`),
      aliases: Array.isArray(record.aliases) ? record.aliases.map((alias) => nonEmptyString(alias, `${what} 的别名`)) : [],
      ...(record.note !== undefined ? { note: record.note as string } : {}),
    };
  }
  if (kind === "rename") {
    return {
      kind,
      characterId: nonEmptyString(record.characterId, `${what} 的 characterId`),
      from: nonEmptyString(record.from, `${what} 的 from`),
      to: nonEmptyString(record.to, `${what} 的 to`),
    };
  }
  if (kind === "note") {
    const characterId = nonEmptyString(record.characterId, `${what} 的 characterId`);
    // from 允许是空串(1223 备注统一):表示这一条现在没有备注(undefined、null 或空串);缺字段仍然拒
    const from = record.from === "" ? "" : nonEmptyString(record.from, `${what} 的 from`);
    const to = nonEmptyString(record.to, `${what} 的 to`);
    if (from === to) throw new Error(`${what}(note) 的 from 与 to 相同,无事可做`);
    return { kind, characterId, from, to };
  }
  if (kind === "aliasEdit") {
    // 场景/道具条目的别名整修(1223 备注统一:第 617 章场景别名的括号残片)。角色条目不走这个——角色有加别名的 alias 类、
    // 改名与删条目,而且角色的别名进说话人解析,动它要连行一起核
    if (record.list !== "scenes" && record.list !== "props") throw new Error(`${what}(aliasEdit) 的 list 只能是 scenes 或 props`);
    if (!Array.isArray(record.remove) || !Array.isArray(record.add)) throw new Error(`${what}(aliasEdit) 的 remove 与 add 必须是数组`);
    return {
      kind, list: record.list,
      entityId: nonEmptyString(record.entityId, `${what} 的 entityId`),
      remove: record.remove.map((alias) => nonEmptyString(alias, `${what} 要删的别名`)),
      add: record.add.map((alias) => nonEmptyString(alias, `${what} 要加的别名`)),
    };
  }
  if (kind === "listNote") {
    // 场景/道具条目改备注(1223 备注·三张表统一):不动编号、名字、别名,所以 rows=noteOnly 的章也许做
    if (record.list !== "scenes" && record.list !== "props") throw new Error(`${what}(listNote) 的 list 只能是 scenes 或 props`);
    const from = record.from === "" ? "" : nonEmptyString(record.from, `${what} 的 from`);
    const to = record.to === "" ? "" : nonEmptyString(record.to, `${what} 的 to`);
    if (from === to) throw new Error(`${what}(listNote) 的 from 与 to 相同,无事可做`);
    return { kind, list: record.list, entityId: nonEmptyString(record.entityId, `${what} 的 entityId`), from, to };
  }
  if (kind === "drop") {
    return {
      kind,
      characterId: nonEmptyString(record.characterId, `${what} 的 characterId`),
      from: nonEmptyString(record.from, `${what} 的 from`),
    };
  }
  if (kind === "clearNote") {
    return {
      kind,
      characterId: nonEmptyString(record.characterId, `${what} 的 characterId`),
      from: nonEmptyString(record.from, `${what} 的 from`),
    };
  }
  throw new Error(`${what} 的 kind 不认识:${String(kind)}`);
}

const ROWS_ACTIONS: readonly RowsAction[] = ["keep", "recomputeStore", "importOverlay", "styleLead", "noteOnly"];
/** rows=noteOnly 的章只许做的改动(都只动备注:角色的 note / clearNote,场景与道具的 listNote)。 */
const NOTE_ONLY_FIXES: readonly TableFix["kind"][] = ["note", "clearNote", "listNote"];

/** styleLead 点名的行:行号是正整数且不重复,from 只认 STYLE_LEADS_SWAP 里的两种开头。 */
function parseStyleRows(raw: unknown, n: number): StyleRowSpec[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`第 ${n} 章 rows=styleLead 必须给出非空的 styleRows`);
  const seen = new Set<number>();
  return raw.map((item, position) => {
    const what = `修复规格第 ${n} 章 styleRows 第 ${position + 1} 项`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${what} 不是对象`);
    const record = item as Record<string, unknown>;
    if (typeof record.index !== "number" || !Number.isInteger(record.index) || record.index <= 0) throw new Error(`${what} 的 index 必须是正整数`);
    if (seen.has(record.index)) throw new Error(`第 ${n} 章的 styleRows 把第 ${record.index} 行点了两遍`);
    seen.add(record.index);
    if (typeof record.from !== "string" || !STYLE_LEADS_SWAP.includes(record.from)) throw new Error(`${what} 的 from 必须是 ${STYLE_LEADS_SWAP.join("/")} 之一,实际:${String(record.from)}`);
    return { index: record.index, from: record.from };
  });
}

/** 规格核对:章号合法且不重复、每条改动字段齐全、章里至少有事可做。返回按章号升序的规格。 */
export function parseFixSpec(raw: unknown): FixSpec {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("修复规格必须是 JSON 对象");
  const list = (raw as Record<string, unknown>).chapters;
  if (!Array.isArray(list) || list.length === 0) throw new Error("修复规格的 chapters 必须是非空数组");
  const seen = new Set<number>();
  const chapters: ChapterSpec[] = [];
  for (const [position, entry] of list.entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`修复规格第 ${position + 1} 项不是对象`);
    const record = entry as Record<string, unknown>;
    const n = record.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n <= 0 || n > MAX_CHAPTER_NUMBER) throw new Error(`修复规格第 ${position + 1} 项的章号不合法:${String(n)}`);
    if (seen.has(n)) throw new Error(`修复规格里第 ${n} 章出现了两次`);
    seen.add(n);
    if (!Array.isArray(record.tableFixes)) throw new Error(`第 ${n} 章的 tableFixes 必须是数组(没有就写空数组)`);
    const tableFixes = record.tableFixes.map((fix, index) => parseTableFix(fix, n, index));
    if (!ROWS_ACTIONS.includes(record.rows as RowsAction)) throw new Error(`第 ${n} 章的 rows 必须是 ${ROWS_ACTIONS.join("/")} 之一,实际:${String(record.rows)}`);
    if (record.rows === "noteOnly" && (tableFixes.length === 0 || tableFixes.some((fix) => !NOTE_ONLY_FIXES.includes(fix.kind)))) {
      throw new Error(`第 ${n} 章:rows=noteOnly 只许做 ${NOTE_ONLY_FIXES.join("/")}(只改备注,不动编号、名字、别名,也不读行),实际:${tableFixes.map((fix) => fix.kind).join("/") || "(没有改动)"}`);
    }
    if (record.styleRows !== undefined && record.rows !== "styleLead") throw new Error(`第 ${n} 章:styleRows 只跟 rows=styleLead 一起用`);
    const styleRows = record.rows === "styleLead" ? parseStyleRows(record.styleRows, n) : undefined;
    if (tableFixes.length === 0 && record.rows === "keep") throw new Error(`第 ${n} 章既没有角色表改动、行也不动,无事可做`);
    chapters.push({ n, tableFixes, rows: record.rows as RowsAction, ...(styleRows ? { styleRows } : {}) });
  }
  chapters.sort((left, right) => left.n - right.n);
  const manifestSha256 = (raw as Record<string, unknown>).manifestSha256;
  if (manifestSha256 !== undefined && (typeof manifestSha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifestSha256))) {
    throw new Error("修复规格的 manifestSha256 若写了,须是 64 位小写 sha256");
  }
  return { chapters, ...(manifestSha256 ? { manifestSha256 } : {}) };
}

// ---------- 角色表改动(纯函数) ----------

function listCharacters(table: EntityTable, where: string): EntityCharacter[] {
  const raw = table.characters;
  if (!Array.isArray(raw)) throw new Error(`${where}:角色表的 characters 不是数组`);
  return raw.map((entry, position) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${where}:characters 第 ${position + 1} 项不是对象`);
    const record = entry as Record<string, unknown>;
    if (typeof record.characterId !== "string" || record.characterId.trim() === "") throw new Error(`${where}:characters 第 ${position + 1} 项没有 characterId`);
    if (typeof record.name !== "string" || record.name.trim() === "") throw new Error(`${where}:characters 第 ${position + 1} 项(${record.characterId})没有 name`);
    if (record.aliases !== undefined && !Array.isArray(record.aliases)) throw new Error(`${where}:characters 第 ${position + 1} 项(${record.characterId})的 aliases 不是数组`);
    return entry as EntityCharacter;
  });
}

/** 角色表 → 应用口播函数要的身份清单。 */
export function charactersOf(table: EntityTable): VoiceoverCharacterIdentity[] {
  return listCharacters(table, "角色表").map((person) => ({
    characterId: person.characterId,
    name: person.name,
    aliases: Array.isArray(person.aliases) ? person.aliases : [],
  }));
}

export interface TableFixResult {
  table: EntityTable;
  /** 人读的改动说明 */
  changes: string[];
  /** 已是修后状态、这次不用动的条数 */
  alreadyApplied: number;
  /** 角色表内容有没有变 */
  touched: boolean;
}

/** 角色表的身份撞名,按核对的次序列出来:编号重复、名字重复、别名与别人的名字撞(应用解析说话人要求唯一)。 */
function identityClashes(characters: EntityCharacter[], where: string): string[] {
  const ids = new Set<string>();
  const names = new Set<string>();
  const clashes: string[] = [];
  for (const person of characters) {
    if (ids.has(person.characterId)) clashes.push(`${where}:改动后编号 ${person.characterId} 重复`);
    if (names.has(person.name)) clashes.push(`${where}:改动后名字「${person.name}」重复`);
    ids.add(person.characterId);
    names.add(person.name);
  }
  for (const person of characters) {
    for (const alias of person.aliases ?? []) {
      if (alias !== person.name && names.has(alias)) clashes.push(`${where}:改动后「${alias}」既是 ${person.name} 的别名、又是别人的名字,应用解析说话人会不唯一`);
    }
  }
  return clashes;
}

/**
 * 把规格里的改动逐条落到角色表上。每一条都先核前提:编号在不在、名字有没有被占、库内是不是待导入区的前缀……
 * 任何一条不满足就抛错(整章不动,不绕)。已经是修后状态的条目记「已做过」,重跑时自然跳过(幂等)。
 * 改完再核完整性:编号不重复、名字不重复、别名不与别人的名字撞(应用解析说话人要求唯一)。
 * onlyNewIdentityClashes(只改备注的 rows=noteOnly 章用,1223 第九份规格):修前就有的撞名不挡——身份清单没变,应用读到的还是原来那一份
 * (试制章第 1 章「断臂散修」的别名里登记着「铁山」,同章另有一条就叫「铁山」,修前就撞);身份清单一变就拒,所以本次改动不可能新添撞名。
 */
export function applyTableFixes(input: { chapter: string; store: EntityTable; staging: EntityTable | null; fixes: TableFix[]; onlyNewIdentityClashes?: boolean }): TableFixResult {
  const where = `${input.chapter} 的角色表`;
  if (input.fixes.some((fix) => fix.kind === "drop") && input.fixes.some((fix) => fix.kind === "appendStaging")) {
    throw new Error(`${where}:规格里既有要删的条目、又有 appendStaging(整表照待导入区补条目,会把删掉的条目带回来),两样不能同一章混用,拒绝`);
  }
  const before = listCharacters(input.store, where);
  let characters: EntityCharacter[] = JSON.parse(JSON.stringify(before)) as EntityCharacter[];
  const changes: string[] = [];
  let alreadyApplied = 0;
  for (const [position, fix] of input.fixes.entries()) {
    const label = `${input.chapter} 第 ${position + 1} 条角色表改动(${fix.kind})`;
    const find = (characterId: string): EntityCharacter[] => characters.filter((person) => person.characterId === characterId);
    if (fix.kind === "appendStaging") {
      if (!input.staging) throw new Error(`${label}:待导入区没有这一章的 ${STAGING_ENTITIES_FILE},无从同步`);
      const staging = listCharacters(input.staging, `${input.chapter} 待导入区角色表`);
      // 前提:库内每一条都在待导入区里(逐字相同),待导入区只多不少;角色表之外的字段两边必须相同。
      // 补上之后整表照待导入区的原样(含顺序)——量产补的条目不一定接在末尾(2469 的鲁械、游鸦就插在中间)。
      const stagingSet = new Set(staging.map((person) => stable(person)));
      const storeAllInStaging = staging.length >= characters.length && characters.every((person) => stagingSet.has(stable(person)));
      if (!storeAllInStaging) throw new Error(`${label}:库内角色表里有待导入区没有的条目(或同一条内容不同),不能按「补上待导入区多出来的」处理`);
      const { characters: _storeChars, ...storeRest } = input.store;
      const { characters: _stagingChars, ...stagingRest } = input.staging;
      if (stable(storeRest) !== stable(stagingRest)) throw new Error(`${label}:库内与待导入区的角色表除 characters 之外还有别的字段不同,不敢只取待导入区的 characters,交人看`);
      if (characters.length === staging.length) {
        alreadyApplied += 1;
        continue;
      }
      for (const added of staging.filter((person) => !characters.some((old) => stable(old) === stable(person)))) changes.push(`补 ${added.name}(${added.characterId}),与待导入区一致`);
      characters = JSON.parse(JSON.stringify(staging)) as EntityCharacter[];
      continue;
    }
    if (fix.kind === "alias") {
      const hits = find(fix.characterId);
      if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.characterId} 在角色表里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
      const person = hits[0]!;
      const aliases = Array.isArray(person.aliases) ? person.aliases : [];
      const missing = fix.add.filter((alias) => !aliases.includes(alias));
      if (missing.length === 0) {
        alreadyApplied += 1;
        continue;
      }
      person.aliases = [...aliases, ...missing];
      changes.push(`给 ${person.name}(${person.characterId}) 加别名:${missing.join("、")}`);
      continue;
    }
    if (fix.kind === "append") {
      const byId = find(fix.characterId);
      const byName = characters.filter((person) => person.name === fix.name);
      if (byId.length === 1 && byName.length === 1 && byId[0] === byName[0]) {
        alreadyApplied += 1;
        continue;
      }
      if (byId.length > 0) throw new Error(`${label}:编号 ${fix.characterId} 已被 ${byId.map((person) => person.name).join("、")} 占用,拒绝`);
      if (byName.length > 0) throw new Error(`${label}:名字「${fix.name}」已被 ${byName.map((person) => person.characterId).join("、")} 占用,拒绝`);
      characters.push({ characterId: fix.characterId, name: fix.name, aliases: [...fix.aliases], ...(fix.note !== undefined ? { note: fix.note } : {}) });
      changes.push(`补 ${fix.name}(${fix.characterId})`);
      continue;
    }
    if (fix.kind === "note") {
      const hits = find(fix.characterId);
      if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.characterId} 在角色表里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
      const person = hits[0]!;
      // 现值:没有备注(undefined / null)按空串比,规格写 from:"" 就能对上;别的非字符串原样留着,让下面报「不是字符串」
      const current = person.note === undefined || person.note === null ? "" : person.note;
      if (current === fix.to) {
        alreadyApplied += 1;
        continue;
      }
      if (current !== fix.from) {
        // 现值不是字符串(手工改过片、或写入器出错)也报这一句,不抛看不懂的 TypeError
        const now = person.note === undefined || person.note === null
          ? "没有备注"
          : typeof person.note === "string"
            ? `「${person.note.slice(0, 24)}${person.note.length > 24 ? "…" : ""}」`
            : `不是字符串(${Array.isArray(person.note) ? "数组" : typeof person.note})`;
        throw new Error(`${label}:${person.name}(${fix.characterId}) 的备注现在不是规格写的那一句(${now}),拒绝(规格过期)`);
      }
      person.note = fix.to;
      changes.push(`改 ${person.name}(${fix.characterId}) 的备注:「${fix.from.slice(0, 16)}${fix.from.length > 16 ? "…" : ""}」→「${fix.to}」`);
      continue;
    }
    if (fix.kind === "clearNote") {
      const hits = find(fix.characterId);
      if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.characterId} 在角色表里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
      const person = hits[0]!;
      // 没有备注(应用自己写空备注时不带这个键)、空串、null 都算已清过
      if (person.note === undefined || person.note === null || person.note === "") {
        alreadyApplied += 1;
        continue;
      }
      if (person.note !== fix.from) {
        // 现值不是字符串(手工改过片、或写入器出错)也报这一句,不抛看不懂的 TypeError
        const now = typeof person.note === "string"
          ? `「${person.note.slice(0, 24)}${person.note.length > 24 ? "…" : ""}」`
          : `不是字符串(${Array.isArray(person.note) ? "数组" : typeof person.note})`;
        throw new Error(`${label}:${person.name}(${fix.characterId}) 的备注现在不是规格写的那一句(${now}),拒绝(规格过期)`);
      }
      delete person.note;
      changes.push(`清空 ${person.name}(${fix.characterId}) 的备注:「${fix.from.slice(0, 16)}${fix.from.length > 16 ? "…" : ""}」`);
      continue;
    }
    if (fix.kind === "drop") {
      const hits = find(fix.characterId);
      if (hits.length === 0) {
        alreadyApplied += 1;
        continue;
      }
      if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.characterId} 在角色表里出现 ${hits.length} 次,拒绝`);
      const person = hits[0]!;
      if (person.name !== fix.from) throw new Error(`${label}:编号 ${fix.characterId} 现在叫「${person.name}」,不是规格写的「${fix.from}」,拒绝`);
      characters = characters.filter((one) => one !== person);
      changes.push(`删 ${person.name}(${fix.characterId})`);
      continue;
    }
    if (fix.kind === "aliasEdit" || fix.kind === "listNote") continue; // 场景/道具的别名与备注在后面单独一轮里改,不进角色表这一轮
    const hits = find(fix.characterId);
    if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.characterId} 在角色表里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
    const person = hits[0]!;
    if (person.name === fix.to) {
      alreadyApplied += 1;
      continue;
    }
    if (person.name !== fix.from) throw new Error(`${label}:编号 ${fix.characterId} 现在叫「${person.name}」,不是规格写的「${fix.from}」,拒绝`);
    if (characters.some((other) => other !== person && other.name === fix.to)) throw new Error(`${label}:名字「${fix.to}」已被别的条目占用,拒绝`);
    changes.push(`改名 ${fix.characterId}:「${person.name}」→「${fix.to}」`);
    person.name = fix.to;
  }
  // aliasEdit:场景/道具条目的别名整修。只动别名数组;动过的 list 各拷一份再改,没碰的 list 与角色表原对象不动。
  const listsAfter: Record<string, unknown[]> = {};
  let listsChanged = false;
  for (const [position, fix] of input.fixes.entries()) {
    if (fix.kind !== "aliasEdit") continue;
    const label = `${input.chapter} 第 ${position + 1} 条角色表改动(aliasEdit·${fix.list})`;
    const idKey = fix.list === "scenes" ? "sceneId" : "assetId";
    const source = input.store[fix.list];
    if (!Array.isArray(source)) throw new Error(`${label}:这一章的 ${fix.list} 不是数组,拒绝`);
    if (!(fix.list in listsAfter)) listsAfter[fix.list] = JSON.parse(JSON.stringify(source)) as unknown[];
    const list = listsAfter[fix.list]!;
    const hits = list.filter((item) => recordString(item, idKey) === fix.entityId);
    if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.entityId} 在 ${fix.list} 里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
    const item = hits[0] as EntityCharacter;
    const aliases: unknown[] = Array.isArray(item.aliases) ? item.aliases : [];
    const present = fix.remove.filter((alias) => aliases.includes(alias));
    if (present.length === 0) {
      if (fix.add.every((alias) => aliases.includes(alias))) {
        alreadyApplied += 1;
        continue;
      }
      throw new Error(`${label}:${fix.entityId} 要删的别名一个都不在、要加的也不全在,现值与规格对不上,拒绝(规格过期)`);
    }
    if (present.length !== fix.remove.length) throw new Error(`${label}:${fix.entityId} 要删的别名里有现在不在的:${fix.remove.filter((alias) => !aliases.includes(alias)).join("、")},拒绝(规格过期)`);
    const clash = fix.add.filter((alias) => aliases.includes(alias));
    if (clash.length > 0) throw new Error(`${label}:${fix.entityId} 要加的别名已经有了:${clash.join("、")},拒绝`);
    const at = Math.min(...fix.remove.map((alias) => aliases.indexOf(alias)));
    const next = aliases.filter((alias) => !fix.remove.includes(alias));
    next.splice(at, 0, ...fix.add);
    item.aliases = next;
    listsChanged = true;
    changes.push(`别名整整 ${fix.entityId}(${fix.list}):去「${fix.remove.join("、")}」,加「${fix.add.join("、")}」`);
  }
  // listNote:场景/道具条目改备注。同样只动动过的 list 的那一份拷贝;现值不是规格写的那一句就拒(规格过期),已是修后状态记「已做过」。
  for (const [position, fix] of input.fixes.entries()) {
    if (fix.kind !== "listNote") continue;
    const label = `${input.chapter} 第 ${position + 1} 条角色表改动(listNote·${fix.list})`;
    const idKey = fix.list === "scenes" ? "sceneId" : "assetId";
    const source = input.store[fix.list];
    if (!Array.isArray(source)) throw new Error(`${label}:这一章的 ${fix.list} 不是数组,拒绝`);
    if (!(fix.list in listsAfter)) listsAfter[fix.list] = JSON.parse(JSON.stringify(source)) as unknown[];
    const list = listsAfter[fix.list]!;
    const hits = list.filter((item) => recordString(item, idKey) === fix.entityId);
    if (hits.length !== 1) throw new Error(`${label}:编号 ${fix.entityId} 在 ${fix.list} 里${hits.length === 0 ? "不存在" : `出现 ${hits.length} 次`},拒绝`);
    const item = hits[0] as EntityCharacter;
    // 现值:没有备注(undefined / null)按空串比,规格写 from:"" 就能对上
    const current = item.note === undefined || item.note === null ? "" : item.note;
    if (current === fix.to) {
      alreadyApplied += 1;
      continue;
    }
    if (current !== fix.from) {
      const now = item.note === undefined || item.note === null
        ? "没有备注"
        : typeof item.note === "string"
          ? `「${item.note.slice(0, 24)}${item.note.length > 24 ? "…" : ""}」`
          : `不是字符串(${Array.isArray(item.note) ? "数组" : typeof item.note})`;
      throw new Error(`${label}:${fix.entityId} 的备注现在不是规格写的那一句(${now}),拒绝(规格过期)`);
    }
    if (fix.to === "") delete item.note;
    else item.note = fix.to;
    listsChanged = true;
    changes.push(fix.to === ""
      ? `清空 ${fix.entityId}(${fix.list}) 的备注:「${fix.from.slice(0, 16)}${fix.from.length > 16 ? "…" : ""}」`
      : `改 ${fix.entityId}(${fix.list}) 的备注:${fix.from === "" ? "原无备注" : `「${fix.from.slice(0, 16)}${fix.from.length > 16 ? "…" : ""}」`}→「${fix.to}」`);
  }
  for (const [listName, list] of Object.entries(listsAfter)) {
    // 动过的 list 核一遍:别名不能是同一 list 里别人的名字(资产匹配按名字与别名双向找,重了会串)
    const namesInList = new Set(list.map((item) => recordString(item, "name")));
    for (const item of list) {
      for (const alias of Array.isArray((item as EntityCharacter).aliases) ? (item as EntityCharacter).aliases : []) {
        if (alias !== recordString(item, "name") && namesInList.has(alias)) throw new Error(`${where}:改动后「${alias}」既是 ${recordString(item, "name")} 的别名、又是 ${listName} 里别人的名字,拒绝`);
      }
    }
  }
  // 只拦新添撞名(开关只给只改备注的章用):身份清单(编号、名字、别名,按条目序;与应用判断身份变没变用的是同一份投影 charactersOf)没变,
  // 撞名就不可能多出来,修前就有的不挡;身份清单变了就拒。不拿报错句子逐条比——「编号重复」「名字重复」那两句不带次数,条数变多也认不出来(1223 评审指出)。
  if (input.onlyNewIdentityClashes && stable(charactersOf({ ...input.store, characters })) !== stable(charactersOf(input.store))) {
    throw new Error(`${where}:只拦新添撞名的开关开着(只给只改备注的章用),这次改动却动了角色身份清单(编号、名字、别名),拒绝`);
  }
  const clashesAfter = identityClashes(characters, where);
  if (clashesAfter.length > 0 && !input.onlyNewIdentityClashes) throw new Error(clashesAfter[0]!);
  const charactersChanged = stable(characters) !== stable(before);
  const touched = charactersChanged || listsChanged;
  return { table: touched ? { ...input.store, ...(charactersChanged ? { characters } : {}), ...listsAfter } : input.store, changes, alreadyApplied, touched };
}

// ---------- 行的核对与口播重算(纯函数) ----------

/** 新行相对旧行:哪些键的值变了(changed)、哪些键只有旧行有(storedOnly)。 */
export function rowDiffKeys(before: Row, after: Row): { changed: string[]; storedOnly: string[] } {
  const changed: string[] = [];
  for (const key of Object.keys(after)) {
    if (stable(before[key]) !== stable(after[key])) changed.push(key);
  }
  const storedOnly = Object.keys(before).filter((key) => !(key in after));
  return { changed, storedOnly };
}

export interface FallbackReport {
  /** 标签本身是旁白声线(旁白带括注、内心独白、V.S.)、应用按设计归旁白的行 */
  narratorVariants: string[];
  /** 未注册的说话人(群演等)兜底成旁白的行——这类是应用设计的兜底,不是缺陷,列出来供人看 */
  unregistered: string[];
}

/** 归旁白声线的行分两类列出。 */
export function fallbackReport(rows: Row[]): FallbackReport {
  const narratorVariants: string[] = [];
  const unregistered: string[] = [];
  for (const row of [...rows].sort((left, right) => left.index - right.index)) {
    if (row.speechMode === "none") continue;
    const utterances = Array.isArray(row.speechUtterances) ? row.speechUtterances : [];
    const parts = utterances.length > 0
      ? utterances.map((part) => ({ speaker: recordString(part, "speaker") ?? "", speakerId: recordString(part, "speakerId") ?? "" }))
      : [{ speaker: recordString(row, "speaker") ?? "", speakerId: recordString(row, "speakerId") ?? "" }];
    for (const part of parts) {
      if (part.speakerId !== "narrator" || !part.speaker) continue;
      (isNarratorVoicedLabel(part.speaker) ? narratorVariants : unregistered).push(`#${row.index} ${part.speaker}`);
    }
  }
  return { narratorVariants, unregistered };
}

/** 用应用自己的口播校验逐行过一遍,返回报错(通过为空)。 */
export function auditRows(rows: Row[], characters: VoiceoverCharacterIdentity[]): string[] {
  const errors: string[] = [];
  for (const row of [...rows].sort((left, right) => left.index - right.index)) {
    try {
      assertStoryboardSpeech(row as unknown as Parameters<typeof assertStoryboardSpeech>[0], characters);
    } catch (error) {
      errors.push(`分镜 ${row.id} ${errorText(error)}`);
    }
  }
  return errors;
}

/** 分镜行的关联资产里,长得像实体编号(char-/char_/scene-/prop_)、却不在本章角色表(角色/场景/道具)里的那些。 */
export function danglingEntityIds(rows: Row[], table: EntityTable): string[] {
  const ids = new Set<string>();
  for (const key of ["characters", "scenes", "props"]) {
    const list = table[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      for (const field of ["characterId", "sceneId", "assetId"]) {
        const value = recordString(item, field);
        if (value) ids.add(value);
      }
    }
  }
  const dangling = new Set<string>();
  for (const row of rows) {
    for (const asset of Array.isArray(row.assetIds) ? row.assetIds : []) {
      if (typeof asset === "string" && ENTITY_ID_RE.test(asset) && !ids.has(asset)) dangling.add(asset);
    }
  }
  return [...dangling].sort();
}

/**
 * 修前、修后各算一遍悬空编号;修后多出来的(修前找得到、修后找不到)= 有条目被删而本章分镜行还在引用它 → 整章拒。
 * 1223 第八份评审补的闸:此前只算进报告、不在通过条件里,drop 全靠生成器的前置检查——绕开执行脚本直接调修复器会照写。
 * 修前就悬空的编号不怪本次改动,照旧只进报告。
 */
function danglingPair(id: string, rowsBefore: Row[], rowsAfter: Row[], tableBefore: EntityTable, tableAfter: EntityTable): { danglingBefore: string[]; danglingAfter: string[] } {
  const danglingBefore = danglingEntityIds(rowsBefore, tableBefore);
  const danglingAfter = danglingEntityIds(rowsAfter, tableAfter);
  const created = danglingAfter.filter((one) => !danglingBefore.includes(one));
  if (created.length > 0) {
    throw new Error(`${id}:角色表改完之后,分镜行的关联资产里有 ${created.length} 个实体编号在表里找不到了(修前找得到):${created.slice(0, 3).join(",")}——多半是有条目被删,而本章分镜行还在引用它;这样的章不写,拒绝`);
  }
  return { danglingBefore, danglingAfter };
}

/**
 * 在役分镜表文本 → 应用解析函数 → 分镜行。入参与应用生成段逐项对齐(useProductionPlanningActions.ts:540–567):
 * 角色表 = 本章修后的角色表;章身份与 sourceScript 由调用方给(与原有行对齐);unknownSpeaker 传 "narrator"。
 * 解析出错即拒(应用:throw new Error(`分镜表结构无效:…`));行身份逐行核对。
 */
export function buildRowsFromTable(input: {
  chapterId: string;
  tableText: string;
  characters: VoiceoverCharacterIdentity[];
  identity: { sourceId: string; revision: number };
  sourceScript: { entryId: string; updatedAt: number };
  parseStoryboardTable: AppParseStoryboardTable;
  toStoryboardItems: AppToStoryboardItems;
}): { rows: Row[]; parseWarnings: number } {
  const { chapterId } = input;
  const parsed = input.parseStoryboardTable(input.tableText, chapterId, { requireShotSemantics: true });
  if (!Array.isArray(parsed?.rows)) throw new Error(`${chapterId}:应用解析函数没有给出 rows 数组,拒绝`);
  if (parsed.errors.length > 0) {
    throw new Error(`${chapterId}:分镜表文本过不了应用自己的解析,拒绝:${parsed.errors.slice(0, 3).join(";")}${parsed.errors.length > 3 ? "…" : ""}`);
  }
  const items = input.toStoryboardItems(parsed.rows, chapterId, input.characters, input.identity, { unknownSpeaker: "narrator", sourceScript: input.sourceScript });
  if (!Array.isArray(items) || items.length !== parsed.rows.length) throw new Error(`${chapterId}:应用行生成函数给出 ${Array.isArray(items) ? items.length : "非数组"} 行,解析出 ${parsed.rows.length} 行,拒绝`);
  items.forEach((item, offset) => {
    const expectedId = `sb-${chapterId}-${String(offset + 1).padStart(3, "0")}`;
    if (!item || typeof item !== "object" || item.id !== expectedId || item.index !== offset + 1 || recordString(item, "episodeId") !== chapterId) {
      throw new Error(`${chapterId}:生成的第 ${offset + 1} 行身份不对(id=${recordString(item, "id")},index=${String(item?.index)},episodeId=${String(recordString(item, "episodeId"))}),应为 ${expectedId},拒绝`);
    }
  });
  return { rows: items, parseWarnings: parsed.warnings.length };
}

export interface SpeakerPartChange {
  /** 这一段的标签(台词里的「某某（情绪）」) */
  speaker: string;
  before: string;
  after: string;
}

export interface RowChange {
  index: number;
  parts: SpeakerPartChange[];
}

export interface SpeechRecompute {
  rows: Row[];
  rowChanges: RowChange[];
  /** 重算行与原有行在说话人键之外的差异(键 → 有差异的行数)。只报告,不采用:原有行的这些字段保持原值。 */
  otherDiffKeys: Array<{ key: string; rows: number }>;
  changed: boolean;
}

const idOf = (value: unknown): string => (typeof value === "string" ? value : String(value));

/**
 * 只换说话人编号。逐行先核身份(行数、id、序号、章),再核重算行与原有行的台词本身逐段相同(标签、正文、行首标签、
 * 口播文本都一样——不一样说明应用解析函数的口径与这一行落库时不同,不敢只换说话人,拒绝),
 * 然后只把 speakerId 与 speechUtterances[].speakerId 换成重算结果;其余键一律保持原值。
 * 显式无词行(speechMode=none)两边一致就不动。
 */
export function recomputeSpeech(before: Row[], fresh: Row[], where: string): SpeechRecompute {
  if (before.length !== fresh.length) throw new Error(`${where}:重算出 ${fresh.length} 行,原有 ${before.length} 行,行数不同,拒绝`);
  const rows: Row[] = [];
  const rowChanges: RowChange[] = [];
  const otherCount = new Map<string, number>();
  const noteOther = (key: string): void => { otherCount.set(key, (otherCount.get(key) ?? 0) + 1); };
  for (const [offset, old] of before.entries()) {
    const next = fresh[offset]!;
    if (old.id !== next.id || old.index !== next.index || old.episodeId !== next.episodeId) {
      throw new Error(`${where}:第 ${offset + 1} 行对不上(${String(old.id)} / ${String(next.id)}),拒绝`);
    }
    const { changed, storedOnly } = rowDiffKeys(old, next);
    for (const key of changed) if (!SPEAKER_KEYS.includes(key)) noteOther(key);
    for (const key of storedOnly) if (!SPEAKER_KEYS.includes(key)) noteOther(`仅旧行有:${key}`);
    if (old.speechMode === "none" || next.speechMode === "none") {
      if (old.speechMode !== next.speechMode) throw new Error(`${where}:第 ${old.index} 行的无词标记与重算结果不同(${String(old.speechMode)} / ${String(next.speechMode)}),拒绝`);
      rows.push(old);
      continue;
    }
    const oldParts = old.speechUtterances;
    const nextParts = next.speechUtterances;
    if (!Array.isArray(oldParts) || oldParts.length === 0 || !Array.isArray(nextParts) || nextParts.length === 0) {
      throw new Error(`${where}:第 ${old.index} 行没有逐段声音(speechUtterances),不敢只换说话人,拒绝`);
    }
    if (oldParts.length !== nextParts.length) {
      throw new Error(`${where}:第 ${old.index} 行的逐段声音数不同(${oldParts.length} / ${nextParts.length}):应用解析函数的口径与这一行落库时不同,拒绝`);
    }
    if (old.speaker !== next.speaker || old.line !== next.line || old.ttsSpokenText !== next.ttsSpokenText) {
      throw new Error(`${where}:第 ${old.index} 行的行首标签或口播文本与重算结果不同,应用解析函数的口径与这一行落库时不同,拒绝`);
    }
    const parts: SpeakerPartChange[] = [];
    for (const [position, oldPart] of oldParts.entries()) {
      const oldRecord = oldPart as Record<string, unknown>;
      const nextRecord = nextParts[position] as Record<string, unknown>;
      if (oldRecord.speaker !== nextRecord.speaker || oldRecord.text !== nextRecord.text) {
        throw new Error(`${where}:第 ${old.index} 行第 ${position + 1} 段的标签或正文与重算结果不同,应用解析函数的口径与这一行落库时不同,拒绝`);
      }
      if (oldRecord.speakerId !== nextRecord.speakerId) {
        parts.push({ speaker: idOf(nextRecord.speaker), before: idOf(oldRecord.speakerId), after: idOf(nextRecord.speakerId) });
      }
    }
    if (parts.length === 0 && old.speakerId === next.speakerId) {
      rows.push(old);
      continue;
    }
    rows.push({ ...old, speakerId: next.speakerId, speechUtterances: nextParts } as Row);
    rowChanges.push({ index: old.index, parts });
  }
  return {
    rows, rowChanges, changed: rowChanges.length > 0,
    otherDiffKeys: [...otherCount.entries()].sort((left, right) => left[0].localeCompare(right[0])).map(([key, count]) => ({ key, rows: count })),
  };
}

/** 一行上有产出的键(图/视频/配音等;空串、false、空数组不算)。 */
function outputKeysOf(row: Row): string[] {
  return OUTPUT_KEYS.filter((key) => {
    const value = row[key];
    if (value === undefined || value === null || value === "" || value === false) return false;
    return !(Array.isArray(value) && value.length === 0);
  });
}

/** 库内的行上有任何产出就不是「干净的量产行」,不许重算。返回带产出的行号与键。 */
export function outputRows(rows: Row[]): Array<{ index: number; keys: string[] }> {
  const hits: Array<{ index: number; keys: string[] }> = [];
  for (const row of rows) {
    const keys = outputKeysOf(row);
    if (keys.length > 0) hits.push({ index: row.index, keys });
  }
  return hits;
}

// ---------- 演绎说明开头(1221 第五份规格) ----------

/**
 * styleLead 的命中规则(规格生成器与独立核对器同一口径;两份 Python 是手抄副本,以这里为准):有词行、有逐段声音、
 * 每一段都是旁白声线、首段标签是应用认定的旁白声线行(直接用应用自己的 isNarratorVoicedLabel:内心独白 OS 记法、
 * 旁白/vo/画外音/解说标签、V.S. 开头——这三类是应用**按设计**交给旁白声线的;未注册说话人兜底成旁白的行不算,
 * 那些行该去登记说话人,不是改说明)、行上没有任何产出、演绎说明的开头是 STYLE_LEADS_SWAP 里的一种。
 */
export function styleLeadTarget(row: Row): boolean {
  if (row.speechMode === "none") return false;
  const parts = row.speechUtterances;
  if (!Array.isArray(parts) || parts.length === 0) return false;
  if (!parts.every((part) => recordString(part, "speakerId") === "narrator")) return false;
  if (!isNarratorVoicedLabel(recordString(parts[0], "speaker") ?? "")) return false;
  if (outputKeysOf(row).length > 0) return false;
  const style = recordString(row, "voiceStyle") ?? "";
  return STYLE_LEADS_SWAP.some((lead) => style.startsWith(lead));
}

export interface StyleRowChange {
  index: number;
  before: string;
  after: string;
}

export interface StyleLeadRecompute {
  rows: Row[];
  styleChanges: StyleRowChange[];
  changed: boolean;
}

/**
 * 只换点名行 voiceStyle 的开头:STYLE_LEADS_SWAP 里的那种 → STYLE_LEAD_NARRATION,后面的演绎文字与其余键一律保持原值。
 * 规格点名的行集合必须与按 styleLeadTarget 对现库算出的集合对得上,对不上就是规格过期,整章拒:点名的行开头既不是
 * 规格写的那个、也不是修后的;点名的行不满足命中规则(如写前有了产出);命中规则的行规格没点名。
 * 已是修后开头的点名行记「已做过」,重跑时自然跳过(幂等)。
 */
export function restyleStyleLead(before: readonly Row[], styleRows: readonly StyleRowSpec[], where: string): StyleLeadRecompute {
  const offsetOf = new Map<number, number>();
  before.forEach((row, offset) => {
    if (offsetOf.has(row.index)) throw new Error(`${where}:第 ${row.index} 行出现了两次,拒绝`);
    offsetOf.set(row.index, offset);
  });
  const pending = new Set<number>();
  for (const row of before) if (styleLeadTarget(row)) pending.add(row.index);
  const rows = [...before] as Row[];
  const styleChanges: StyleRowChange[] = [];
  const listed = new Set<number>();
  for (const item of styleRows) {
    if (listed.has(item.index)) throw new Error(`${where}:规格把第 ${item.index} 行点了两遍,拒绝`);
    listed.add(item.index);
    const offset = offsetOf.get(item.index);
    if (offset === undefined) throw new Error(`${where}:规格点名的第 ${item.index} 行不在这一章里,拒绝`);
    const row = before[offset]!;
    const style = recordString(row, "voiceStyle") ?? "";
    if (style.startsWith(STYLE_LEAD_NARRATION)) continue;
    if (!style.startsWith(item.from)) throw new Error(`${where}:第 ${item.index} 行的演绎说明开头是「${style.slice(0, 12)}」,不是规格写的「${item.from}」,也不是修后的「${STYLE_LEAD_NARRATION}」,拒绝(规格过期)`);
    if (!pending.has(item.index)) throw new Error(`${where}:规格点名的第 ${item.index} 行不满足命中规则(要有逐段声音、都是旁白声线、首段是旁白声线行、行上没有产出),拒绝(规格过期)`);
    const after = STYLE_LEAD_NARRATION + style.slice(item.from.length);
    rows[offset] = { ...row, voiceStyle: after } as Row;
    styleChanges.push({ index: item.index, before: style, after });
  }
  for (const index of pending) {
    if (!listed.has(index)) throw new Error(`${where}:第 ${index} 行也命中规则,规格却没点名(规格过期),拒绝`);
  }
  return { rows, styleChanges, changed: styleChanges.length > 0 };
}

// ---------- 清单按位换名(纯函数) ----------

export interface ReplacePair {
  chapter: string;
  domain: typeof ENTITY | "storyboards";
  /** 退役的旧片名(现在登记着) */
  retire: string;
  /** 接它位置的新片名 */
  add: string;
}

export interface ReplaceMerge {
  next: Manifest;
  rawNext: string;
  othersUnchanged: boolean;
  chapterIndexUnchanged: boolean;
  activeChapterUnchanged: boolean;
  versionUnchanged: boolean;
}

/**
 * 清单按位换名:退役的旧片名在原位置换成新片名,其余条目逐条不动;清单条数不变。
 * 旧片名必须登记着、新片名必须没登记、一片只换一次;片名必须落在规格点名的章与域下。
 * 四个「不变」是对序列化之后的清单再读回来比的。
 */
export function mergeManifestReplace(before: Manifest, pairs: ReplacePair[]): ReplaceMerge {
  if (!Array.isArray(before.shards)) throw new Error("清单没有 shards 数组,拒绝换名");
  const existing = new Set(before.shards);
  const swap = new Map<string, string>();
  for (const pair of pairs) {
    for (const [kind, name] of [["retire", pair.retire], ["add", pair.add]] as const) {
      const match = SHARD_NAME_RE.exec(name);
      if (!match || match[1] !== pair.chapter || match[2] !== pair.domain) throw new Error(`换名对的 ${kind}「${name}」不是 chapters/${pair.chapter}/${pair.domain}-NNN-<哈希>.json 形态,拒绝`);
    }
    if (!existing.has(pair.retire)) throw new Error(`要退役的分片不在清单里:${pair.retire}`);
    if (existing.has(pair.add)) throw new Error(`新分片名已在清单里:${pair.add}`);
    if (swap.has(pair.retire)) throw new Error(`同一片退役两次:${pair.retire}`);
    if ([...swap.values()].includes(pair.add)) throw new Error(`同一片登记两次:${pair.add}`);
    swap.set(pair.retire, pair.add);
  }
  const expected = before.shards.map((name) => swap.get(name) ?? name);
  const next: Manifest = { ...before, shards: expected };
  const rawNext = JSON.stringify(next, null, 2);
  const back = JSON.parse(rawNext) as Manifest;
  return {
    next,
    rawNext,
    othersUnchanged: back.shards.length === before.shards.length && stable(back.shards) === stable(expected),
    chapterIndexUnchanged: stable(back.chapterIndex) === stable(before.chapterIndex),
    activeChapterUnchanged: stable(back.activeChapterId) === stable(before.activeChapterId),
    versionUnchanged: back.version === before.version,
  };
}

/** 退役的旧分片挪进回收夹(保留 chapters/… 相对路径;不删)。源件已不在 = 上次挪过了,照样记「已挪」。 */
export function moveRetiredShards(targetDir: string, trashDir: string, retired: string[]): { moved: string[]; failed: string[] } {
  const moved: string[] = [];
  const failed: string[] = [];
  for (const name of retired) {
    const match = SHARD_NAME_RE.exec(name);
    if (!match) {
      failed.push(name);
      continue;
    }
    const source = path.join(targetDir, name);
    if (!fs.existsSync(source)) {
      moved.push(name);
      continue;
    }
    const target = path.join(trashDir, name);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(source, target);
      moved.push(name);
    } catch (error) {
      failed.push(`${name}(${errorText(error)})`);
    }
  }
  return { moved, failed };
}

// ---------- 规划产物核对(纯函数) ----------

export interface PlannedReplaceCheck { ok: boolean; reason: string }

/** 规划器产物必须:全部落在本批章的点名域下、名唯一、不撞现有名、条目逐字往返、每个待换的章与域恰好一片。 */
export function checkPlannedReplace(input: {
  planned: PlannedFile[];
  expected: Array<{ chapter: string; domain: string; items: unknown[] }>;
  existingNames: ReadonlySet<string>;
  isSafeShardName: (name: string) => boolean;
}): PlannedReplaceCheck {
  const namesLegal = input.planned.every((file) => {
    const match = SHARD_NAME_RE.exec(file.name);
    return !!match && input.isSafeShardName(file.name)
      && input.expected.some((item) => item.chapter === match[1] && item.domain === match[2]);
  });
  const nameUniq = new Set(input.planned.map((file) => file.name)).size === input.planned.length;
  const dupWithExisting = input.planned.filter((file) => input.existingNames.has(file.name)).map((file) => file.name);
  const perDomainOk = input.expected.every((item) => input.planned.filter((file) => file.name.startsWith(`chapters/${item.chapter}/${item.domain}-`)).length === 1);
  const roundTrip = input.expected.every((item) => {
    const file = input.planned.find((candidate) => candidate.name.startsWith(`chapters/${item.chapter}/${item.domain}-`));
    if (!file) return false;
    try {
      return stable(itemsOfShardContent(file.content, item.domain === ENTITY ? DOMAIN_ENTITY : "storyboards")) === stable(item.items);
    } catch {
      return false;
    }
  });
  const total = input.planned.length === input.expected.length;
  const ok = namesLegal && nameUniq && dupWithExisting.length === 0 && perDomainOk && roundTrip && total;
  return {
    ok,
    reason: ok ? "" : `域合法=${namesLegal}; 名唯一=${nameUniq}; 撞现有名=${dupWithExisting.length}; 每章每域恰好一片=${perDomainOk}; 条目逐字往返=${roundTrip}; 片数=${input.planned.length}/${input.expected.length}`,
  };
}

// ---------- 主流程 ----------

export interface PreparedChapter {
  n: number;
  id: string;
  rowsAction: RowsAction;
  /** 不按待导入处理的原因(库里已有这一章的条目或分镜片) */
  skipped: string | null;
  entityShardOld: string;
  tableBefore: EntityTable;
  tableAfter: EntityTable;
  tableChanges: string[];
  tableTouched: boolean;
  /** 本章登记着的分镜分片(只有 rows=noteOnly 的章记;其余处理恒为空数组):写后复核要它们原样还在、不在换名对里 */
  untouchedRowsShards: string[];
  rowsShardOld: string | null;
  rowsBefore: Row[];
  /** 修后的行(没变的行保持原对象) */
  rowsAfter: Row[];
  rowChanges: RowChange[];
  /** styleLead 换过演绎说明开头的行(别的行处理恒为空) */
  styleChanges: StyleRowChange[];
  otherDiffKeys: Array<{ key: string; rows: number }>;
  auditBefore: string[];
  auditAfter: string[];
  fallbackBefore: FallbackReport;
  fallbackAfter: FallbackReport;
  danglingBefore: string[];
  danglingAfter: string[];
  /** 覆盖件目录与要写进去的文件(待导入章才有;rows.json 之外的三个源文件按原始字节) */
  overlay: { dir: string; files: Array<{ name: string; bytes: Buffer }> } | null;
  sourceSha256: Partial<Record<SourceFileName | typeof STAGING_ENTITIES_FILE, string>>;
}

export interface ReportChapter {
  n: number;
  id: string;
  rowsAction: RowsAction;
  /** 不按待导入处理的原因(库里已有这一章的条目或分镜片) */
  skipped: string | null;
  entityShardOld: string;
  tableAfter: EntityTable;
  tableChanges: string[];
  tableTouched: boolean;
  /** rows=noteOnly 的章没读的分镜分片(写后复核要它们原样还在);其余处理恒为空数组 */
  untouchedRowsShards: string[];
  rowsShardOld: string | null;
  /** 原有行的条数 */
  rowsBefore: number;
  rowChanges: RowChange[];
  /** styleLead 换过演绎说明开头的行:行号、换前、换后 */
  styleChanges: StyleRowChange[];
  /** 重算行与原有行在说话人键之外的差异(键 → 行数):只报告,原有行的这些字段保持原值 */
  otherDiffKeys: Array<{ key: string; rows: number }>;
  auditBefore: string[];
  auditAfter: string[];
  fallbackBefore: FallbackReport;
  fallbackAfter: FallbackReport;
  danglingBefore: string[];
  danglingAfter: string[];
  sourceSha256: Partial<Record<SourceFileName | typeof STAGING_ENTITIES_FILE, string>>;
  tableCharactersAfter: string[];
  overlayDir: string | null;
}

export interface FixGuards {
  appRunningRechecks: Array<{ at: "before-first-shard" | "before-manifest-swap"; blocked: boolean; hits: string[] }>;
  lock: { dir: string; holderFile: string; released: boolean };
  manifestRecheck?: { unchanged: boolean; sha256AtStart: string; sha256Now: string };
  snapshot?: SnapshotCheck;
  snapshotRecheck?: SnapshotCheck;
  reusedRecheck?: { checked: number; missing: string[]; changed: string[] };
}

export interface FixRecovery {
  manifestShardsNow: number | null;
  manifestShardsBefore: number;
  written: string[];
  reused: string[];
  targetDir: string;
  manifestBackupPath: string;
  manifestBackupSha256: string;
  snapshotDir: string;
  trashDir: string;
  steps: string[];
}

export interface FixReport {
  mode: "plan" | "apply";
  batchLabel: string;
  projectDir: string;
  projectId: string;
  targetDir: string;
  isRealProject: boolean;
  appRunning: boolean;
  specChapters: number;
  chapters: ReportChapter[];
  store: { version: number; manifestShardsBefore: number; manifestBytesBefore: number; manifestSha256Before: string; onDiskJsonBefore: number };
  plan: {
    pairs: ReplacePair[];
    newShards: string[];
    totalBytes: number;
    manifestShardsAfter: number;
    manifestOthersUnchanged: boolean;
    chapterIndexUnchanged: boolean;
    activeChapterUnchanged: boolean;
    versionUnchanged: boolean;
    trashDir: string;
  };
  applied?: {
    written: string[];
    reused: string[];
    rewritten?: string[];
    retiredMoved: string[];
    retiredLeft: string[];
    manifestShardsAfter: number;
    onDiskJsonAfter: number;
    verified: boolean;
    chaptersVerified: number;
    rolledBack?: string[];
  };
  writePhase?: WritePhase;
  guards?: FixGuards;
  failure?: string;
  manifestBackup?: ManifestBackupInfo;
  recovery?: FixRecovery;
}

export interface SpeakerFixDeps {
  projectDir: string;
  projectId: string;
  /** 存盘目录(入口按应用同一套路径解析算出,并已过 checkStoreDir) */
  targetDir: string;
  /** 入口按真实路径判定(resolveIsRealProject) */
  isRealProject: boolean;
  /** 待导入区根(IP/MA/three-artifacts) */
  stagingRoot: string;
  /** 覆盖件目录根(待导入章重算后的四个源文件落这里;之后主导入器以它为 staging 入库) */
  overlayRoot: string;
  /** 是否落覆盖件(计划模式也能落:它在存盘之外) */
  writeOverlay: boolean;
  spec: FixSpec;
  batchLabel: string;
  apply: boolean;
  /** 报告落盘路径;"" = 不落报告(实写时必须有) */
  reportPath: string;
  snapshotRoot: string;
  /** 查应用是否在驾,返回命中的进程行;每次调用都现查 */
  checkAppRunning: () => string[];
  // ---- 应用侧能力(入口注入;测试用真函数) ----
  parseStoryboardTable: AppParseStoryboardTable;
  toStoryboardItems: AppToStoryboardItems;
  /** 应用的规划器(只喂本次要换的域) */
  planShards: (state: Record<string, unknown[]>, version: number) => PlannedFile[];
  isSafeShardName: (name: string) => boolean;
  // ---- 只给测试改的三项;入口不传 ----
  /** 退役分片的回收夹根;缺省 = <项目目录>/backups/store/shard-trash */
  trashRoot?: string;
  /** 清单换上之后、挪旧片之前调用一次:用来在这段窗口里把盘上弄坏,证明复核真的在起作用。它抛错就按「清单换上之后出错」处理。 */
  afterManifestSwap?: () => void;
  log?: (text: string) => void;
  now?: () => Date;
}

const registeredOf = (shards: readonly string[], chapterId: string, slug: string): string[] =>
  shards.filter((name) => name.startsWith(`chapters/${chapterId}/${slug}-`));

/**
 * 章在存盘里的编号以清单为准:章目录名至少三位、不补到四位(chapter-006、chapter-068、chapter-755、chapter-1038)。
 * 量产的 chapterIdOf 补足四位,只对 1000 以后的章恰好等于存盘编号;1220 第二份规格含 1000 以前的章,
 * 按四位去找会报「实体表分片 0 片」。按章号找到的章目录不是恰好一个就拒(分不清是哪一章)。
 */
export function chapterIdInStore(shards: readonly string[], n: number): string {
  const ids = new Set<string>();
  for (const name of shards) {
    const match = /^chapters\/(chapter-(\d+))\/entity-extractions-/.exec(name);
    if (match && Number(match[2]) === n) ids.add(match[1]);
  }
  if (ids.size !== 1) {
    throw new Error(`第 ${n} 章:清单里按章号找到的章目录不是恰好 1 个(实际 ${ids.size}${ids.size > 0 ? `:${[...ids].join(",")}` : ""}),拒绝`);
  }
  return [...ids][0];
}

/** 读一片只含一个域的分片,取出域数组;域不止一个就拒(换掉它会丢别的东西)。 */
function readSingleDomainShard(targetDir: string, name: string, domain: string): unknown[] {
  const parsed = readJsonFile(path.join(targetDir, name), `分片 ${name}`) as { state?: Record<string, unknown> };
  const keys = Object.keys(parsed.state ?? {});
  if (keys.length !== 1 || keys[0] !== domain) throw new Error(`分片 ${name} 里不止 ${domain} 一个域(${keys.join(",")}),换掉它会丢别的东西,拒绝`);
  const list = parsed.state?.[domain];
  if (!Array.isArray(list)) throw new Error(`分片 ${name} 的 ${domain} 不是数组,拒绝`);
  return list;
}

/** 报告里的一章:不带角色表全文与行全文(报告给人看,全文物证在分片里)。 */
function chapterReport(chapter: PreparedChapter): ReportChapter {
  const overlayDir = chapter.overlay?.dir ?? null;
  return {
    n: chapter.n, id: chapter.id, rowsAction: chapter.rowsAction, skipped: chapter.skipped,
    entityShardOld: chapter.entityShardOld, tableAfter: chapter.tableAfter, tableChanges: chapter.tableChanges, tableTouched: chapter.tableTouched,
    rowsShardOld: chapter.rowsShardOld, untouchedRowsShards: chapter.untouchedRowsShards, rowChanges: chapter.rowChanges, styleChanges: chapter.styleChanges, otherDiffKeys: chapter.otherDiffKeys,
    auditBefore: chapter.auditBefore, auditAfter: chapter.auditAfter,
    fallbackBefore: chapter.fallbackBefore, fallbackAfter: chapter.fallbackAfter,
    danglingBefore: chapter.danglingBefore, danglingAfter: chapter.danglingAfter,
    sourceSha256: chapter.sourceSha256,
    tableCharactersAfter: charactersOf(chapter.tableAfter).map((person) => `${person.name}(${person.characterId})${person.aliases.length > 0 ? `[${person.aliases.join(",")}]` : ""}`),
    rowsBefore: chapter.rowsBefore.length,
    overlayDir,
  };
}

/**
 * 清单换上之后出错时的回退步骤:写进报告与错误消息,由人执行(工具到这一步不再动存盘)。
 * 次序固定为「旧片挪回存盘 → 清单原子换回 → 新片挪走」,任何一步之后都不出现「登记了、文件不在」:
 * 旧片先回来时是未登记件(清单还登记着新片名,新片都在);清单换回后旧片重新是登记件、已在盘上;新片最后才走。
 * 清单先换回(1220 评审指出的旧次序)或新片先挪走,都有整批退役旧片「登记了、文件不在」的窗口。
 */
function recoverySteps(input: {
  projectDir: string; targetDir: string; trashDir: string; manifestBackupPath: string; manifestBackupSha256: string; snapshotDir: string;
  pairs: ReplacePair[]; newCount: number; writtenCount: number; reusedCount: number; manifestShardsBefore: number;
}): string[] {
  const manifestPath = path.join(input.targetDir, "manifest.json");
  const manifestTemp = `${manifestPath}.tmp-rollback`;
  return [
    `1. 确认应用没在运行、没有别的写入器在跑(ps 里没有 three_artifacts_);回退做完之前不要启动应用。`,
    `2. 先把退役的旧分片挪回存盘:把回收夹 ${input.trashDir} 里的旧分片按 chapters/… 相对路径挪回 ${input.targetDir}(共 ${input.pairs.length} 片;清单此刻还登记着新片名,它们是未登记件,不碍读)。回收夹里没有的是本来就没挪走、还在存盘里,不用动。这一步要在换清单之前做:清单先换回去,这 ${input.pairs.length} 片就成了「登记了、文件不在」。`,
    input.manifestBackupPath
      ? `3. 再回退清单(临时名 + 改名,不直接往 manifest.json 上拷):把写前清单留底 ${input.manifestBackupPath} 拷成 ${manifestTemp},核对它与留底逐字节相同(sha256 ${input.manifestBackupSha256}),再改名覆盖 ${manifestPath};它是换名之前的清单,换回后登记 ${input.manifestShardsBefore} 片。临时名拷好、还没改名时停了手:清单还是完整的新清单,接着改名即可,不要重拷。`
      : `3. 再回退清单:写前清单留底没有落成(不该出现),这一步做不了,不要动 manifest.json——做完第 2 步后按第 5 步整库回退写前快照;没有快照就停手交人。`,
    `4. 最后收走本次的新片 ${input.newCount} 片(名单见报告 plan.newShards;其中本次新写 ${input.writtenCount} 片${input.reusedCount > 0 ? `、复用 ${input.reusedCount} 片` : ""}):换回清单后它们成了未登记件,应用下次存盘会当孤儿清走——挪进 ${path.join(input.projectDir, "backups", "store", "shard-trash", "manual-rollback")},保留 chapters/… 相对路径,不要直接删。`,
    `5. 留底也丢了就整份回退写前快照:${input.snapshotDir || "(没有快照)"}。做完跑 python3 apps/build/scripts/store_snapshot_guard.py audit --root <项目目录>,登记数 = 盘上数之后再启动应用;仍报「盘上有但未登记」的是盘上本就多出的未登记件(不是本次换名留下的),另行找出来挪走。`,
  ];
}

/** 备一章:定位分片、读源件、落角色表改动、重算口播并核对。备好的数据计划与实写共用。 */
function prepareChapter(deps: SpeakerFixDeps, spec: ChapterSpec, shardsBefore: readonly string[]): PreparedChapter {
  const id = chapterIdInStore(shardsBefore, spec.n);
  const { targetDir } = deps;
  const entityNames = registeredOf(shardsBefore, id, ENTITY);
  if (entityNames.length !== 1) throw new Error(`${id}:清单里本章的实体表分片不是恰好 1 片(实际 ${entityNames.length}),拒绝`);
  const entityShardOld = entityNames[0]!;
  const entityItems = readSingleDomainShard(targetDir, entityShardOld, DOMAIN_ENTITY);
  if (entityItems.length !== 1) throw new Error(`${id}:实体表分片 ${entityShardOld} 里的条目不是恰好 1 条(实际 ${entityItems.length}),拒绝`);
  const tableBefore = entityItems[0] as EntityTable;
  if (tableBefore.episodeId !== id) throw new Error(`${id}:实体表分片 ${entityShardOld} 里的条目不属于本章(episodeId=${String(tableBefore.episodeId)}),拒绝`);

  // 待导入区是量产工位的目录名(补足四位),与存盘里的章编号不是一回事:1000 以前的章没有量产件,找不到就是没有。
  const stagingDir = path.join(deps.stagingRoot, `vol${volOf(spec.n)}_batch`, "ch", chapterIdOf(spec.n));
  const stagingEntitiesPath = path.join(stagingDir, STAGING_ENTITIES_FILE);
  let stagingTable: EntityTable | null = null;
  const sourceSha256: PreparedChapter["sourceSha256"] = {};
  if (fs.existsSync(stagingEntitiesPath)) {
    const bytes = fs.readFileSync(stagingEntitiesPath);
    sourceSha256[STAGING_ENTITIES_FILE] = sha256Hex(bytes);
    const stagingParsed = JSON.parse(bytes.toString("utf8")) as { state?: { entityExtractions?: unknown[] } };
    const hit = (stagingParsed.state?.entityExtractions ?? []).find((item) => recordString(item, "episodeId") === id);
    if (!hit) throw new Error(`${id}:待导入区 ${stagingEntitiesPath} 里没有本章的实体表条目,拒绝`);
    stagingTable = hit as EntityTable;
  }

  // styleLead 且没有角色表改动:角色表不写也不核完整性——库里原有的重名、别名相撞不该挡住只换演绎说明的章。
  const tableFix = spec.rows === "styleLead" && spec.tableFixes.length === 0
    ? { table: tableBefore, changes: [] as string[], alreadyApplied: 0, touched: false }
    : applyTableFixes({ chapter: id, store: tableBefore, staging: stagingTable, fixes: spec.tableFixes, ...(spec.rows === "noteOnly" ? { onlyNewIdentityClashes: true } : {}) });
  const charactersBefore = charactersOf(tableBefore);
  const charactersAfter = charactersOf(tableFix.table);

  const awdNames = registeredOf(shardsBefore, id, AWD);
  const sbNames = registeredOf(shardsBefore, id, SB);
  const base = {
    n: spec.n,
    id,
    rowsAction: spec.rows,
    skipped: null as string | null,
    entityShardOld,
    tableBefore,
    tableAfter: tableFix.table,
    tableChanges: tableFix.changes,
    tableTouched: tableFix.touched,
    rowsShardOld: null as string | null,
    untouchedRowsShards: spec.rows === "noteOnly" ? sbNames : [],
    otherDiffKeys: [] as Array<{ key: string; rows: number }>,
    overlay: null as PreparedChapter["overlay"],
    sourceSha256,
  };

  if (spec.rows === "noteOnly") {
    // 只改备注:不读分镜分片、不跑口播校验(角色身份清单没变,行与本次改动无关;试制章的分镜分片可能不止一片、行本来就可能不合格)。
    // 分镜分片一个字节不碰——写盘时只规划角色表这一片,写后复核要 sbNames 原样还在、不在换名对里。
    if (stable(charactersBefore) !== stable(charactersAfter)) throw new Error(`${id}:rows=noteOnly 的章角色身份清单(编号、名字、别名)变了,拒绝`);
    return {
      ...base, rowsBefore: [], rowsAfter: [], rowChanges: [], styleChanges: [], auditBefore: [], auditAfter: [],
      fallbackBefore: { narratorVariants: [], unregistered: [] }, fallbackAfter: { narratorVariants: [], unregistered: [] }, danglingBefore: [], danglingAfter: [],
    };
  }

  if (spec.rows === "importOverlay") {
    if (awdNames.length > 0 || sbNames.length > 0) {
      return {
        ...base, skipped: `已在库(清单里有本章的 ${[awdNames.length > 0 ? AWD : "", sbNames.length > 0 ? SB : ""].filter(Boolean).join("、")} 分片),不按待导入处理`,
        rowsBefore: [], rowsAfter: [], rowChanges: [], styleChanges: [], auditBefore: [], auditAfter: [],
        fallbackBefore: { narratorVariants: [], unregistered: [] }, fallbackAfter: { narratorVariants: [], unregistered: [] }, danglingBefore: [], danglingAfter: [],
      };
    }
    const sourceBytes: Record<string, Buffer> = {};
    for (const name of SOURCE_FILES) {
      const file = path.join(stagingDir, name);
      if (!fs.existsSync(file)) throw new Error(`${id}:待导入区没有 ${file},拒绝`);
      sourceBytes[name] = fs.readFileSync(file);
      sourceSha256[name as SourceFileName] = sha256Hex(sourceBytes[name]!);
    }
    const stagingRows = JSON.parse(sourceBytes["rows.json"]!.toString("utf8")) as Row[];
    if (!Array.isArray(stagingRows) || stagingRows.length === 0) throw new Error(`${id}:待导入区 rows.json 不是非空数组,拒绝`);
    // 章身份与 sourceScript:与主导入器入库时写的条目对齐(剧本条目 id = work-{ts}-ep{n}v1)。
    const sourceIds = new Set(stagingRows.map((row) => recordString(row, "sourceId")));
    const revisions = new Set(stagingRows.map((row) => row.revision));
    if (sourceIds.size !== 1 || sourceIds.has(null) || revisions.size !== 1) throw new Error(`${id}:待导入区分镜行的 sourceId/revision 不全相同,章身份无从取,拒绝`);
    const identity = { sourceId: [...sourceIds][0]!, revision: [...revisions][0] as number };
    const draft = buildChapterWorkItems(spec.n, {
      drama: sourceBytes["drama.md"]!.toString("utf8"),
      directorPlan: sourceBytes["directorPlan.md"]!.toString("utf8"),
      sbt: sourceBytes["sbt.md"]!.toString("utf8"),
    })[0]!;
    const { rows: fresh } = buildRowsFromTable({
      chapterId: id, tableText: sourceBytes["sbt.md"]!.toString("utf8"), characters: charactersAfter, identity,
      sourceScript: { entryId: draft.id, updatedAt: draft.updatedAt }, parseStoryboardTable: deps.parseStoryboardTable, toStoryboardItems: deps.toStoryboardItems,
    });
    const recompute = recomputeSpeech(stagingRows, fresh, id);
    const auditAfter = auditRows(recompute.rows, charactersAfter);
    if (auditAfter.length > 0) throw new Error(`${id}:角色表修好、口播重算之后,行仍过不了应用的口播校验(${auditAfter.length} 条):${auditAfter.slice(0, 3).join(";")}。规格没把病因找全,拒绝`);
    return {
      ...base,
      rowsBefore: stagingRows, rowsAfter: recompute.rows, rowChanges: recompute.rowChanges, styleChanges: [], otherDiffKeys: recompute.otherDiffKeys,
      auditBefore: auditRows(stagingRows, charactersBefore), auditAfter,
      fallbackBefore: fallbackReport(stagingRows), fallbackAfter: fallbackReport(recompute.rows),
      ...danglingPair(id, stagingRows, recompute.rows, tableBefore, tableFix.table),
      overlay: {
        // 覆盖件目录显式拼出来(不拿待导入区路径换前缀:换不成就会写进量产的待导入区);章目录名跟待导入区同一套(量产的四位),
        // 主导入器按它去找——不用存盘里的章编号(1000 以前是三位)。
        dir: path.join(deps.overlayRoot, `vol${volOf(spec.n)}_batch`, "ch", chapterIdOf(spec.n)),
        files: [
          { name: "drama.md", bytes: sourceBytes["drama.md"]! },
          { name: "directorPlan.md", bytes: sourceBytes["directorPlan.md"]! },
          { name: "sbt.md", bytes: sourceBytes["sbt.md"]! },
          // 行没变的章,rows.json 按待导入区的原始字节落(逐字节就是量产件);变了的重排后落。
          { name: "rows.json", bytes: recompute.changed ? Buffer.from(JSON.stringify(recompute.rows, null, 1), "utf8") : sourceBytes["rows.json"]! },
          { name: STAGING_ENTITIES_FILE, bytes: Buffer.from(JSON.stringify({ state: { entityExtractions: [tableFix.table] }, version: 11 }, null, 1), "utf8") },
        ],
      },
    };
  }

  // keep / recomputeStore / styleLead:行在库里。
  if (sbNames.length !== 1) throw new Error(`${id}:清单里本章的分镜分片不是恰好 1 片(实际 ${sbNames.length}),拒绝`);
  if (awdNames.length === 0) throw new Error(`${id}:清单里本章没有剧本条目分片,在役分镜表文本无从取,拒绝`);
  const rowsShardOld = sbNames[0]!;
  const storedRows = readSingleDomainShard(targetDir, rowsShardOld, "storyboards") as Row[];
  if (storedRows.length === 0 || storedRows.some((row) => row.episodeId !== id)) throw new Error(`${id}:分镜分片 ${rowsShardOld} 里有不属于本章的行,拒绝`);
  const auditBefore = auditRows(storedRows, charactersBefore);
  if (spec.rows === "keep") {
    const auditAfter = auditRows(storedRows, charactersAfter);
    if (auditAfter.length > 0) {
      // 规格要删、且现在还在表里的条目,有在本章分镜里有台词的:删不得(删了这些台词就没有说话人了),与下面的归因无关。
      // (早就不在表里的不算——那是重跑,行不合格另有原因。)
      const droppedSpeaking: string[] = [];
      for (const fix of spec.tableFixes) {
        if (fix.kind !== "drop" || !charactersBefore.some((person) => person.characterId === fix.characterId)) continue;
        const speaks = storedRows.some((row) => (Array.isArray(row.speechUtterances) ? row.speechUtterances : []).some((part) => recordString(part, "speakerId") === `character:${fix.characterId}`));
        if (speaks) droppedSpeaking.push(fix.characterId);
      }
      if (droppedSpeaking.length > 0) {
        throw new Error(`${id}:规格要删的条目 ${droppedSpeaking.slice(0, 3).join("、")} 在本章分镜里有台词指向它,删了这些台词就没有说话人了;有台词的条目不删(要删就得连行一起另议),拒绝`);
      }
      // 角色身份清单(编号、名字、别名)没变的章——本次没有改到身份,只改了备注,或身份上的改动早已做过——修前修后的校验结果必然相同:
      // 过不了是现有的行本来就不合格,不怪规格。这样的章照样不让过;要不要靠重算口播去修是另一件事(行上有产出的章不能重算)。
      const cause = stable(charactersBefore) === stable(charactersAfter)
        ? "这一章的角色身份清单没变(本次没有改到编号、名字、别名:只改了备注,或改动早已做过),这些行修前就过不了,是现有的行本来就不合格,与本次改动无关;先修这一章的行(想靠重算口播来修的,行上有产出的章不能重算)"
        : "规格应把这一章的 rows 设为 recomputeStore";
      throw new Error(`${id}:角色表修好之后,库内现有的行仍过不了应用的口播校验(${auditAfter.length} 条):${auditAfter.slice(0, 3).join(";")}。${cause},拒绝`);
    }
    return {
      ...base, rowsShardOld, rowsBefore: storedRows, rowsAfter: storedRows, rowChanges: [], styleChanges: [], auditBefore, auditAfter,
      fallbackBefore: fallbackReport(storedRows), fallbackAfter: fallbackReport(storedRows),
      ...danglingPair(id, storedRows, storedRows, tableBefore, tableFix.table),
    };
  }
  if (spec.rows === "styleLead") {
    // 只换点名行演绎说明的开头;这一章别的行可以带产出(不动它们)。对有词行,应用的口播校验不读 voiceStyle,只换开头不会让
    // 校验结果变不过——这里照核一遍,为的是同批带角色表改动(styleRows 配 tableFixes)的情形,也不让现有行本来就不合格的章混过去。
    const restyle = restyleStyleLead(storedRows, spec.styleRows ?? [], id);
    const auditAfterErrors = auditRows(restyle.rows, charactersAfter);
    if (auditAfterErrors.length > 0) {
      // 按行比集合,不比条数:修前就不过、修后仍不过的行不算新增;修后新增的才是本批角色表改动带来的
      const auditedRowId = (entry: string): string => /^分镜 (\S+) /.exec(entry)?.[1] ?? entry;
      const beforeIds = new Set(auditBefore.map(auditedRowId));
      const newlyBroken = auditAfterErrors.filter((entry) => !beforeIds.has(auditedRowId(entry)));
      const cause = newlyBroken.length > 0
        ? `其中 ${newlyBroken.length} 行是修前没报错、修后新增的(第 ${newlyBroken.slice(0, 3).map(auditedRowId).join("、")} 行),是本批的角色表改动让行对不上了,规格写错了`
        : "修前就不过的行这次都还在(没有新增),是这一章现有的行本来就不合格,与换演绎说明无关,先修这一章";
      throw new Error(`${id}:本章的行过不了应用的口播校验(${auditAfterErrors.length} 条;修前 ${auditBefore.length} 条)。${cause}:${auditAfterErrors.slice(0, 3).join(";")},拒绝`);
    }
    const auditAfter = auditAfterErrors;
    return {
      ...base, rowsShardOld, rowsBefore: storedRows, rowsAfter: restyle.rows, rowChanges: [], styleChanges: restyle.styleChanges, otherDiffKeys: [],
      auditBefore, auditAfter,
      fallbackBefore: fallbackReport(storedRows), fallbackAfter: fallbackReport(restyle.rows),
      ...danglingPair(id, storedRows, restyle.rows, tableBefore, tableFix.table),
    };
  }
  const outputs = outputRows(storedRows);
  if (outputs.length > 0) {
    throw new Error(`${id}:库内的行上已有产出(第 ${outputs.slice(0, 5).map((hit) => hit.index).join("、")} 镜:${outputs[0]!.keys.join(",")}),重算口播会与已有产出对不上,拒绝`);
  }
  const agentWorkData = awdNames.flatMap((name) => readSingleDomainShard(targetDir, name, "agentWorkData"));
  const novelNames = registeredOf(shardsBefore, id, "novel-chapters");
  const novelChapters = novelNames.flatMap((name) => {
    const parsed = readJsonFile(path.join(targetDir, name), `分片 ${name}`) as { state?: Record<string, unknown> };
    const list = parsed.state?.novelChapters;
    return Array.isArray(list) ? list : [];
  });
  // 入参与应用生成段逐项对齐(卷一恢复工具同款):章身份取本章 novelChapters 条目,sourceScript 取最新 scriptDraft 条目。
  const built = buildRegenerateRows({
    chapterId: id, agentWorkData, entityExtractions: [tableFix.table], novelChapters,
    parseStoryboardTable: deps.parseStoryboardTable, toStoryboardItems: deps.toStoryboardItems,
  });
  const recompute = recomputeSpeech(storedRows, built.rows, id);
  const auditAfter = auditRows(recompute.rows, charactersAfter);
  if (auditAfter.length > 0) throw new Error(`${id}:角色表修好、口播重算之后,行仍过不了应用的口播校验(${auditAfter.length} 条):${auditAfter.slice(0, 3).join(";")}。规格没把病因找全,拒绝`);
  return {
    ...base, rowsShardOld, rowsBefore: storedRows, rowsAfter: recompute.rows, rowChanges: recompute.rowChanges, styleChanges: [], otherDiffKeys: recompute.otherDiffKeys,
    auditBefore, auditAfter,
    fallbackBefore: fallbackReport(storedRows), fallbackAfter: fallbackReport(recompute.rows),
    ...danglingPair(id, storedRows, recompute.rows, tableBefore, tableFix.table),
  };
}

export function runSpeakerFix(deps: SpeakerFixDeps): FixReport {
  const log = deps.log ?? ((text: string) => process.stdout.write(text));
  const manifestPath = path.join(deps.targetDir, "manifest.json");
  const spec = deps.spec;

  // 报告不得落进存盘目录:存盘里只许本工具写分片与清单。
  if (deps.reportPath && reportPathInsideStore({ reportPath: deps.reportPath, storeDir: deps.targetDir })) {
    throw new Error(`中止:报告路径落在存盘目录内(${deps.reportPath})。报告请落到存盘之外(如 backups/store/ 下)`);
  }
  // 保险 1:起点查在驾。
  const runningAtStart = deps.checkAppRunning();
  if (runningAtStart.length > 0 && deps.isRealProject) {
    throw new Error(`应用正在运行,不写真存盘。请先退出应用:\n  ${runningAtStart.join("\n  ")}`);
  }
  if (!fs.existsSync(manifestPath)) throw new Error(`存盘清单不存在: ${manifestPath}`);
  const manifestBytesBefore = fs.readFileSync(manifestPath);
  const manifestBefore = JSON.parse(manifestBytesBefore.toString("utf8")) as Manifest;
  if (!Array.isArray(manifestBefore.shards)) throw new Error("清单没有 shards 数组,拒绝");
  const shardsBefore: string[] = manifestBefore.shards;
  const version = typeof manifestBefore.version === "number" ? manifestBefore.version : 11;
  const existing = new Set(shardsBefore);
  const onDiskJsonBefore = countStoreJsonFiles(deps.targetDir);
  const storeInfo = {
    version,
    manifestShardsBefore: shardsBefore.length,
    manifestBytesBefore: manifestBytesBefore.length,
    manifestSha256Before: sha256Hex(manifestBytesBefore),
    onDiskJsonBefore,
  };

  // 逐章备数据。
  const prepared: PreparedChapter[] = [];
  for (const chapter of spec.chapters) prepared.push(prepareChapter(deps, chapter, shardsBefore));

  // 覆盖件(待导入章):落在存盘之外,计划模式下也能落。覆盖件目录必须在覆盖件根之下、且不得落进待导入区或存盘目录。
  const overlayWritten: string[] = [];
  if (deps.writeOverlay) {
    for (const chapter of prepared) {
      if (!chapter.overlay) continue;
      const overlayDir = path.resolve(chapter.overlay.dir);
      if (!overlayDir.startsWith(`${path.resolve(deps.overlayRoot)}${path.sep}`)) throw new Error(`中止:覆盖件目录不在覆盖件根之下(${overlayDir})`);
      if (overlayDir === path.resolve(deps.stagingRoot) || overlayDir.startsWith(`${path.resolve(deps.stagingRoot)}${path.sep}`)) throw new Error(`中止:覆盖件根落在待导入区之内(${overlayDir}),会盖掉量产的源件`);
      if (reportPathInsideStore({ reportPath: overlayDir, storeDir: deps.targetDir })) throw new Error(`中止:覆盖件目录落在存盘目录内(${overlayDir})`);
      for (const file of chapter.overlay.files) writeAtomicSync(path.join(overlayDir, file.name), file.bytes);
      overlayWritten.push(overlayDir);
    }
  }

  const live = prepared.filter((chapter) => chapter.skipped === null);
  const entityExpected = live.filter((chapter) => chapter.tableTouched).map((chapter) => ({ chapter: chapter.id, domain: ENTITY, items: [chapter.tableAfter], table: chapter.tableAfter }));
  const rowsExpected = live.filter((chapter) => (chapter.rowsAction === "recomputeStore" && chapter.rowChanges.length > 0)
    || (chapter.rowsAction === "styleLead" && chapter.styleChanges.length > 0))
    .map((chapter) => ({ chapter: chapter.id, domain: "storyboards" as const, items: chapter.rowsAfter, rows: chapter.rowsAfter }));

  // 规划器切分命名,核对产物;规划出来的名字若与现登记的相同(内容没变到换名的程度),这一片就不换。
  const planned: PlannedFile[] = [];
  const pairs: ReplacePair[] = [];
  if (entityExpected.length > 0) {
    const plannedEntity = deps.planShards({ entityExtractions: entityExpected.flatMap((item) => item.items) }, version);
    const check = checkPlannedReplace({
      planned: plannedEntity, existingNames: existing, isSafeShardName: deps.isSafeShardName,
      expected: entityExpected.map(({ chapter, domain, items }) => ({ chapter, domain, items })),
    });
    if (!check.ok) throw new Error(`中止不写:角色表的规划产物核对不过——${check.reason}`);
    for (const item of entityExpected) {
      const file = plannedEntity.find((candidate) => candidate.name.startsWith(`chapters/${item.chapter}/${ENTITY}-`))!;
      if (file.name === live.find((chapter) => chapter.id === item.chapter)!.entityShardOld) continue;
      planned.push(file);
      pairs.push({ chapter: item.chapter, domain: ENTITY, retire: live.find((chapter) => chapter.id === item.chapter)!.entityShardOld, add: file.name });
    }
  }
  if (rowsExpected.length > 0) {
    const plannedRows = deps.planShards({ storyboards: rowsExpected.flatMap((item) => item.rows) }, version);
    const check = checkPlannedReplace({
      planned: plannedRows, existingNames: existing, isSafeShardName: deps.isSafeShardName,
      expected: rowsExpected.map(({ chapter, domain, items }) => ({ chapter, domain, items })),
    });
    if (!check.ok) throw new Error(`中止不写:分镜行的规划产物核对不过——${check.reason}`);
    for (const item of rowsExpected) {
      const owner = live.find((chapter) => chapter.id === item.chapter)!;
      const file = plannedRows.find((candidate) => candidate.name.startsWith(`chapters/${item.chapter}/${SB}-`))!;
      if (file.name === owner.rowsShardOld) continue;
      planned.push(file);
      pairs.push({ chapter: item.chapter, domain: "storyboards", retire: owner.rowsShardOld!, add: file.name });
    }
  }
  const newNames = planned.map((file) => file.name);
  const merge = pairs.length > 0 ? mergeManifestReplace(manifestBefore, pairs) : null;
  const trashDir = path.join(deps.trashRoot ?? path.join(deps.projectDir, "backups", "store", "shard-trash"), `${sanitizeLabel(deps.batchLabel)}-${(deps.now ?? (() => new Date()))().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`);

  const report: FixReport = {
    mode: deps.apply ? "apply" : "plan",
    batchLabel: deps.batchLabel,
    projectDir: deps.projectDir,
    projectId: deps.projectId,
    targetDir: deps.targetDir,
    isRealProject: deps.isRealProject,
    appRunning: runningAtStart.length > 0,
    specChapters: spec.chapters.length,
    chapters: prepared.map(chapterReport),
    store: storeInfo,
    plan: {
      pairs,
      newShards: newNames,
      totalBytes: planned.reduce((sum, file) => sum + Buffer.byteLength(file.content, "utf8"), 0),
      manifestShardsAfter: merge ? merge.next.shards.length : shardsBefore.length,
      manifestOthersUnchanged: merge ? merge.othersUnchanged : true,
      chapterIndexUnchanged: merge ? merge.chapterIndexUnchanged : true,
      activeChapterUnchanged: merge ? merge.activeChapterUnchanged : true,
      versionUnchanged: merge ? merge.versionUnchanged : true,
      trashDir,
    },
  };
  if (overlayWritten.length > 0) log(`[speaker-fix] 覆盖件已落(${overlayWritten.length} 章):${deps.overlayRoot}\n`);

  if (pairs.length === 0 || !deps.apply) {
    if (deps.reportPath) writeReport(report, deps.reportPath);
    log(`${JSON.stringify(report, null, 1)}\n`);
    log(`[speaker-fix] ${deps.apply ? "无事可做" : "计划模式,未写盘"}:${live.length} 章备好,换名 ${pairs.length} 对,清单 ${shardsBefore.length} → ${report.plan.manifestShardsAfter}。 skipped=${prepared.length - live.length}\n`);
    return report;
  }
  if (!merge || !merge.othersUnchanged || !merge.chapterIndexUnchanged || !merge.activeChapterUnchanged || !merge.versionUnchanged) {
    if (deps.reportPath) writeReport(report, deps.reportPath);
    log(`${JSON.stringify(report, null, 1)}\n`);
    throw new Error(`中止不写: 清单其余不变=${merge?.othersUnchanged}; chapterIndex不变=${merge?.chapterIndexUnchanged}; activeChapter不变=${merge?.activeChapterUnchanged}; version不变=${merge?.versionUnchanged}`);
  }

  // ================= 实写阶段 =================
  // 规格记了所读清单的指纹(第五份规格 B 起):写之前核一次。只在本批真有事可写时核——写完重跑同一份规格是无事可做,
  // 那时清单已换,不该拒(幂等重跑仍要报无事可做)。它补的是「绕过执行脚本直接调库/入口、拿旧规格写新存盘」这条口子。
  if (spec.manifestSha256 && spec.manifestSha256 !== storeInfo.manifestSha256Before) {
    throw new Error(`中止不写:规格记的清单指纹(${spec.manifestSha256.slice(0, 16)}…)不是现在这份清单(${storeInfo.manifestSha256Before.slice(0, 16)}…):规格不是对这份存盘生成的,或存盘被别的写入器动过。用生成器对现库重新生成规格再跑`);
  }
  if (!deps.reportPath) throw new Error("实写必须指定报告落盘路径:开写之前要先把将要换的分片名清单落到报告文件");
  const onDisk = inspectPlannedTargets(deps.targetDir, planned);
  if (onDisk.conflicts.length > 0) {
    throw new Error(`中止不写:盘上已有同名分片且内容不同(未登记的旧件?),不覆盖:${onDisk.conflicts.slice(0, 3).join(",")}${onDisk.conflicts.length > 3 ? "…" : ""}。请先人工核对、移走这些文件`);
  }
  const toWrite = planned.filter((file) => !onDisk.reusable.has(file.name));
  const reusedFiles = planned.filter((file) => onDisk.reusable.has(file.name));
  const reused = new Set(reusedFiles.map((file) => file.name));
  const rewritten: string[] = [];

  // W2:取排它锁(与主导入器、卷一恢复工具同一个锁目录,互相互斥)。
  const lock: IngestLock = acquireIngestLock({ projectDir: deps.projectDir, batchLabel: deps.batchLabel, pid: process.pid, now: deps.now });
  const guards: FixGuards = { appRunningRechecks: [], lock: { dir: lock.dir, holderFile: lock.holderFile, released: false } };
  report.guards = guards;
  const written: string[] = [];
  let manifestSwapped = false;
  let manifestBackupCreatedPath = "";
  const assertManifestUnchanged = (when: string): void => {
    const now = fs.readFileSync(manifestPath);
    if (!manifestUnchanged(manifestBytesBefore, now)) {
      throw new Error(`${when}存盘清单已变化(开跑时 sha256 ${sha256Hex(manifestBytesBefore)},现在 ${sha256Hex(now)}),拒绝覆盖`);
    }
  };
  const recheckApp = (at: "before-first-shard" | "before-manifest-swap"): void => {
    const hits = deps.checkAppRunning();
    const blocked = hits.length > 0 && deps.isRealProject;
    guards.appRunningRechecks.push({ at, blocked, hits });
    if (blocked) throw new Error(`应用在写入期间被拉起,中止(此前本次新写的分片已撤掉,存盘回到写前):\n  ${hits.join("\n  ")}`);
  };
  const reusedField = (): Pick<NonNullable<FixReport["applied"]>, "reused" | "rewritten"> => ({
    reused: [...reused],
    ...(rewritten.length > 0 ? { rewritten: [...rewritten] } : {}),
  });
  const retiredNames = pairs.map((pair) => pair.retire);

  try {
    // W3:真项目实写前,写前快照必须在位且与现行清单对得上;演练目录不做。
    if (deps.isRealProject) {
      const snapshot = checkSnapshotInPlace({ snapshotRoot: deps.snapshotRoot, manifestSha256: sha256Hex(fs.readFileSync(manifestPath)) });
      guards.snapshot = snapshot;
      if (!snapshot.ok) throw new Error(`中止不写:写前快照校验不过——${snapshot.reason}`);
    }
    // 换清单之前留后手:写前清单的原始字节先落到 <项目目录>/backups/store/ 下。留底落不成就不换清单。
    const backup = keepManifestBackup({ projectDir: deps.projectDir, batchLabel: deps.batchLabel, startedAt: (deps.now ?? (() => new Date()))(), manifestBytes: manifestBytesBefore });
    if (backup.created) manifestBackupCreatedPath = backup.info.path;
    report.manifestBackup = backup.info;
    // 开写之前,报告(含将要换的分片名清单与留底位置)先落盘。
    report.writePhase = "planned";
    writeReport(report, deps.reportPath);
    // 保险 5:清单比对①。
    assertManifestUnchanged("读取之后");
    recheckApp("before-first-shard");
    for (const file of toWrite) {
      writeAtomicSync(path.join(deps.targetDir, file.name), file.content);
      written.push(file.name);
    }
    recheckApp("before-manifest-swap");
    // W3:换清单之前再核一次写前快照。
    if (deps.isRealProject) {
      const recheck = checkSnapshotInPlace({ snapshotRoot: deps.snapshotRoot, manifestSha256: sha256Hex(manifestBytesBefore) });
      guards.snapshotRecheck = recheck;
      if (!recheck.ok) throw new Error(`中止不写:换清单之前再核写前快照不过——${recheck.reason}(本次新写的分片已撤掉,存盘回到写前;外接盘恢复、快照合格后再重跑)`);
    }
    // 保险 5:清单比对②。
    const manifestBytesNow = fs.readFileSync(manifestPath);
    const unchanged = manifestUnchanged(manifestBytesBefore, manifestBytesNow);
    guards.manifestRecheck = { unchanged, sha256AtStart: sha256Hex(manifestBytesBefore), sha256Now: sha256Hex(manifestBytesNow) };
    if (!unchanged) throw new Error("写分片期间存盘清单已变化,拒绝覆盖(本次新写的分片已撤掉)");
    // 复用件再核:不在了就重写并计入 written;内容变了就中止,不覆盖。
    const reusedMissing: string[] = [];
    const reusedChanged: string[] = [];
    for (const file of reusedFiles) {
      const full = path.join(deps.targetDir, file.name);
      if (!fs.existsSync(full)) {
        reusedMissing.push(file.name);
        continue;
      }
      if (!fs.readFileSync(full).equals(Buffer.from(file.content, "utf8"))) reusedChanged.push(file.name);
    }
    guards.reusedRecheck = { checked: reusedFiles.length, missing: reusedMissing, changed: reusedChanged };
    if (reusedChanged.length > 0) {
      throw new Error(`中止不写:复用的分片在换清单之前被改动了(内容与规划产物不同),不覆盖:${reusedChanged.slice(0, 3).join(",")}(本次新写的分片已撤掉,存盘回到写前;请人工核对这些文件)`);
    }
    for (const name of reusedMissing) {
      const file = reusedFiles.find((candidate) => candidate.name === name)!;
      writeAtomicSync(path.join(deps.targetDir, name), file.content);
      written.push(name);
      rewritten.push(name);
      reused.delete(name);
    }
    writeAtomicSync(manifestPath, merge.rawNext);
    manifestSwapped = true;
    deps.afterManifestSwap?.();

    // 换清单之后:把退役的旧分片挪进回收夹(不删)。挪不走的留在盘上成了未登记件,应用下次存盘会当孤儿清走;如实记下。
    const moved = moveRetiredShards(deps.targetDir, trashDir, retiredNames);

    // 写后复核。各个条件各算各的、都算到底。
    let manifestAfter: Manifest;
    try {
      manifestAfter = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    } catch {
      manifestAfter = {} as Manifest;
    }
    const shardsAfterList = Array.isArray(manifestAfter?.shards) ? (manifestAfter.shards as string[]) : null;
    const expectedAfter = merge.next.shards;
    const manifestAsPlanned = shardsAfterList !== null && stable(shardsAfterList) === stable(expectedAfter);
    const missing = shardsAfterList ? shardsAfterList.filter((name) => !fs.existsSync(path.join(deps.targetDir, name))) : ["(清单读不出 shards 数组)"];
    const chapterIndexSame = stable(manifestAfter?.chapterIndex) === stable(manifestBefore.chapterIndex);
    const activeChapterSame = stable(manifestAfter?.activeChapterId) === stable(manifestBefore.activeChapterId);
    const versionSame = manifestAfter?.version === manifestBefore.version;
    const onDiskJsonAfter = countStoreJsonFiles(deps.targetDir);
    const onDiskBalanced = onDiskJsonAfter === (shardsAfterList ? shardsAfterList.length : -1);
    const readBack = (chapterId: string, domain: typeof ENTITY | "storyboards", stateKey: string): unknown[] | null => {
      const name = (shardsAfterList ?? []).find((candidate) => candidate.startsWith(`chapters/${chapterId}/${domain}-`));
      if (!name) return null;
      try {
        return itemsOfShardContent(fs.readFileSync(path.join(deps.targetDir, name), "utf8"), stateKey);
      } catch {
        return null;
      }
    };
    let chaptersVerified = 0;
    for (const chapter of live) {
      const entityBack = readBack(chapter.id, ENTITY, DOMAIN_ENTITY);
      const entityOk = entityBack !== null && stable(entityBack) === stable([chapter.tableAfter]);
      // 待导入章的行不在库里(落在覆盖件目录,由主导入器入库),这里只核它的角色表。
      const rowsBack = chapter.rowsShardOld ? readBack(chapter.id, "storyboards", "storyboards") : null;
      // 只改备注的章(noteOnly)没读行:核它登记着的分镜分片换清单之后原样还在、不在换名对里(本工具没写它们;字节由执行脚本的独立核对器对写前哈希清单核)。
      const untouchedRowsStillThere = chapter.rowsAction === "noteOnly"
        && chapter.untouchedRowsShards.every((name) => shardsAfterList !== null && shardsAfterList.includes(name) && !retiredNames.includes(name) && !newNames.includes(name));
      const rowsOk = chapter.rowsAction === "importOverlay" || untouchedRowsStillThere
        || (chapter.rowsAction !== "noteOnly" && rowsBack !== null && stable(rowsBack) === stable(chapter.rowsAfter));
      if (entityOk && rowsOk) chaptersVerified += 1;
    }
    const verified = missing.length === 0 && manifestAsPlanned && chapterIndexSame && activeChapterSame && versionSame
      && chaptersVerified === live.length && moved.failed.length === 0 && onDiskBalanced;
    report.applied = {
      written, manifestShardsAfter: shardsAfterList ? shardsAfterList.length : shardsBefore.length, onDiskJsonAfter, verified, chaptersVerified,
      retiredMoved: moved.moved, retiredLeft: moved.failed, ...reusedField(),
    };
    report.writePhase = verified ? "verified" : "failed";
    if (!verified) {
      throw new Error(
        `写后复核失败: 登记缺失 ${missing.length}; 清单${manifestAsPlanned ? "与计划一致" : "与计划不一致"}; chapterIndex${chapterIndexSame ? "未变" : "变了"}; `
        + `activeChapterId${activeChapterSame ? "未变" : "变了"}; version${versionSame ? "未变" : "变了"}; 逐章读回 ${chaptersVerified}/${live.length}; `
        + `退役旧片挪走 ${moved.moved.length}/${retiredNames.length}; 盘上 ${onDiskJsonAfter} 片对登记 ${shardsAfterList ? shardsAfterList.length : "?"} 片`,
      );
    }
  } catch (error) {
    const original = errorText(error);
    report.failure = original;
    if (!manifestSwapped) {
      // 清单还没换:撤回本次新写的分片,存盘回到写前,不留「已写、未登记」的文件。
      const rollback = rollbackCreatedShards(deps.targetDir, written, []);
      report.writePhase = "aborted";
      report.applied = { written, manifestShardsAfter: shardsBefore.length, onDiskJsonAfter: countStoreJsonFiles(deps.targetDir), verified: false, chaptersVerified: 0, retiredMoved: [], retiredLeft: [], ...reusedField(), rolledBack: rollback.removed };
      let failure = original;
      if (rollback.failed.length > 0) failure += `;撤回失败:${rollback.failed.join(",")}(这些是「已写、未登记」的分片,请人工处理)`;
      if (manifestBackupCreatedPath !== "") {
        try {
          fs.rmSync(manifestBackupCreatedPath, { force: true });
          if (report.manifestBackup) report.manifestBackup.removed = true;
        } catch (backupError) {
          failure += `;写前清单留底没删掉:${manifestBackupCreatedPath}(${errorText(backupError)};内容与现行清单相同,可人工删除)`;
        }
      }
      report.failure = failure;
      // 撤回或收留底有没做成的地方:原始错误的消息还写着「已撤掉」,只打印它会让人误判——抛带现场的那条,原始错误留在 cause 里。
      if (failure !== original) throw new Error(failure, { cause: error });
      throw error;
    }
    // 清单已换:不撤分片(撤了就成了「登记了、文件不在」),也不再动存盘。现场与回退办法写进报告和错误消息。
    report.writePhase = "failed";
    report.applied ??= { written, manifestShardsAfter: merge.next.shards.length, onDiskJsonAfter: countStoreJsonFiles(deps.targetDir), verified: false, chaptersVerified: 0, retiredMoved: [], retiredLeft: [], ...reusedField() };
    let manifestShardsNow: number | null = null;
    try {
      const manifestNow = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
      if (Array.isArray(manifestNow.shards)) manifestShardsNow = manifestNow.shards.length;
    } catch {
      manifestShardsNow = null;
    }
    const snapshotDir = guards.snapshot?.ok ? guards.snapshot.snapshotDir : "";
    const manifestBackupPath = report.manifestBackup?.path ?? "";
    const recovery: FixRecovery = {
      manifestShardsNow,
      manifestShardsBefore: shardsBefore.length,
      written: [...written],
      reused: [...reused],
      targetDir: deps.targetDir,
      manifestBackupPath,
      manifestBackupSha256: report.manifestBackup?.sha256 ?? "",
      snapshotDir,
      trashDir,
      steps: recoverySteps({
        projectDir: deps.projectDir, targetDir: deps.targetDir, trashDir, manifestBackupPath, manifestBackupSha256: report.manifestBackup?.sha256 ?? "", snapshotDir, pairs,
        newCount: planned.length, writtenCount: written.length, reusedCount: reused.size, manifestShardsBefore: shardsBefore.length,
      }),
    };
    report.recovery = recovery;
    report.failure = `${original}\n回退办法:\n  ${recovery.steps.join("\n  ")}`;
    throw new Error(report.failure);
  } finally {
    // W2:正常结束与出错都释放锁;最终报告(含已写清单)总落盘。
    const released = lock.release();
    guards.lock.released = released.ok;
    if (!released.ok) report.failure = `${report.failure ? `${report.failure};` : ""}排它锁没释放干净:${released.problems.join(";")}(下一批会被它挡住;确认没有写入器在跑后人工删除 ${lock.dir})`;
    try {
      writeReport(report, deps.reportPath);
    } catch (error) {
      log(`[speaker-fix] 最终报告写不进 ${deps.reportPath}: ${errorText(error)}\n`);
    }
    log(`${JSON.stringify(report, null, 1)}\n`);
  }
  const finalMessage = `[speaker-fix] 换名完成并复核通过:${pairs.length} 对(角色表 ${pairs.filter((pair) => pair.domain === ENTITY).length}、分镜行 ${pairs.filter((pair) => pair.domain === "storyboards").length}),新写 ${written.length} 片${reused.size > 0 ? `,复用 ${reused.size} 片` : ""}${rewritten.length > 0 ? `(其中 ${rewritten.length} 片是原打算复用、换清单之前发现已不在而重写的)` : ""};退役旧片 ${retiredNames.length} 片已挪进 ${trashDir};清单 ${shardsBefore.length} 片不变。 skipped=${prepared.length - live.length}\n`;
  log(finalMessage);
  return report;
}

/** 批次标签进目录名之前的清洗(与主导入器的 sanitizeBatchLabel 同款)。 */
function sanitizeLabel(label: string): string {
  return label.trim().replace(/[^\p{Script=Han}A-Za-z0-9._-]/gu, "_").slice(0, 64) || "unlabeled";
}

function writeReport(report: FixReport, reportPath: string): void {
  if (!reportPath) return;
  writeAtomicSync(reportPath, JSON.stringify(report, null, 1));
}
