/**
 * 82 行回归语料(AC2,12-01-dialogue-audio-architecture):
 * 一键生成自 research/regression-corpus.json(生成脚本落 /tmp 不入库,1201),
 * source note: 1201 只读生成;expectChannel 由子任务 A 的 R1 规则给出:on_camera=on,其余=off
 * 首章 22 行(chapter001_all_lines)+ 库内各类抽样 60 行(library_samples_by_notation)。
 * label=null 的 4 行(chapter-002 S05-S08)是「无冒号整行」真形态:行=正文本身,
 * 通道 off 由「无标签=旁白」规则给出(不走 classifyDialogueChannel)。
 * 断言两件事:①每行通道与语料 expectChannel 一致(notation === "on_camera" ? "on" : "off");
 * ②按 shotId 组装的镜,画外/旁白行正文不出现在 buildShotH3Prompt 产物的 <d> 块
 * (张嘴行逐字在场=文案逐字门);③两层同口径(AC3):每行在选声层与提示词层得到
 * 相同的标签与正文(1201 续作段补,回归锁——两层已同调共享切分,落地即绿)。
 */
import { describe, expect, it } from "vitest";
import { buildShotH3Prompt, splitDialogueLines } from "./h3-shot-prompt";
import { classifyDialogueChannel, parseStoryboardSpeech, splitStoryboardSpeechLine } from "@/lib/studio/chapter-voiceover";

/** 语料行还原成台词列的一行:有标签=`标签：正文`;label=null=无冒号整行(正文本身)。 */
function corpusLine(row: (typeof CORPUS)[number]): string {
  return row.label === null ? row.text : `${row.label}：${row.text}`;
}

export const CORPUS = [
  { chapter: "chapter-001", shot: 1, shotId: "sb-chapter-001-001", label: "赵四（凶横；音量不高却笃定，字字砸实）", text: "想活命？手脚都快点！误了太一宗的仙舟——你们这群贱皮子，统统填江眼！", notation: "on_camera" },
  { chapter: "chapter-001", shot: 2, shotId: "sb-chapter-001-002", label: "赵四（冷笑）", text: "矿奴的那点灵气喂矿。人不死就行。死了就换一批，嘿嘿，比灵石便宜。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 3, shotId: "sb-chapter-001-003", label: "赵四（厉声）", text: "偷懒的狗骨头！还没到时辰，谁让你歇的！", notation: "on_camera" },
  { chapter: "chapter-001", shot: 3, shotId: "sb-chapter-001-003", label: "小杂役（哭腔）", text: "监工老爷开恩，捡完这块就搬……", notation: "on_camera" },
  { chapter: "chapter-001", shot: 4, shotId: "sb-chapter-001-004", label: "独孤剑尘（压抑）", text: "十年了。多活一天，这名字就多一天藏不住。喉咙里的血腥味，一天重过一天。残心锁命诀——烧自己的血吊命。烧一年，少一年。……还剩几个一年？", notation: "on_camera" },
  { chapter: "chapter-001", shot: 5, shotId: "sb-chapter-001-005", label: "铁山（嘶哑）", text: "钱掌柜！这半株凝血草，是我拿命从黑风谷刨的。上面还沾着我兄弟的血——他中了尸毒，就等这个救命。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 6, shotId: "sb-chapter-001-006", label: "钱掌柜（漫不经心）", text: "镇上三十万张嘴，三十万条命。你铁山的命？抵不上这草上一块泥。半钱碎银，爱当不当，不当滚。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 6, shotId: "sb-chapter-001-006", label: "铁山（发颤）", text: "半钱？！老子为它废了一条胳膊！", notation: "on_camera" },
  { chapter: "chapter-001", shot: 7, shotId: "sb-chapter-001-007", label: "钱掌柜（冷笑；音量不高，语速不加快，落“石”字后半拍停）", text: "一百两黄金，换一块下品灵石。拿了碎银——去义庄，给你兄弟买口薄皮棺材，才是正理。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 8, shotId: "sb-chapter-001-008", label: "独孤剑尘（低哑）", text: "这双手，使了半辈子剑——如今，连一柄断剑，都握不稳。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 9, shotId: "sb-chapter-001-009", label: "管事", text: "识字么？认得几个，行。吐纳呢，讲过几堂？也好。上去讲引气，半个时辰——粥，可不等人。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 10, shotId: "sb-chapter-001-010", label: "独孤剑尘", text: "灵气，沉在下头。吸气，舌尖轻顶上膛。从鼻进去，过喉咙，往肚脐下面三寸走。走不动？停。别硬压。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 11, shotId: "sb-chapter-001-011", label: "独孤剑尘", text: "呼气，嘴微张，气从齿缝里出。慢。越慢越好。慢到——你只听见自己的气息。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 12, shotId: "sb-chapter-001-012", label: "旁白", text: "灵气，自己朝他身上去了。灯不晃，风不响。不是他在配合天地，是天地，在配合他呼吸。", notation: "narrator_bare" },
  { chapter: "chapter-001", shot: 13, shotId: "sb-chapter-001-013", label: "管事（毫无起伏）", text: "灵根太杂。下一个。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 14, shotId: "sb-chapter-001-014", label: "管事", text: "晏燎。到你了。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 15, shotId: "sb-chapter-001-015", label: "管事", text: "灵根驳杂。不管饭。下一个，没了，领粥去。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 15, shotId: "sb-chapter-001-015", label: "旁白", text: "「灵根驳杂」，像石头砸进深潭——连个泡都没起。", notation: "narrator_bare" },
  { chapter: "chapter-001", shot: 16, shotId: "sb-chapter-001-016", label: "旁白", text: "归元——他背上那柄断剑。十年前那个雪夜，剑断了，剑心也裂了。十年，没出过一声。……可今晚，它震了。", notation: "narrator_bare" },
  { chapter: "chapter-001", shot: 17, shotId: "sb-chapter-001-017", label: "独孤剑尘（压抑）", text: "背囊里，归元又是一烫。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 18, shotId: "sb-chapter-001-018", label: "太一宗弟子（轻狂）", text: "这镇子灵矿产量又涨了，明年还能翻倍。今晚教引气的那个男人——四十载灵气锁死在经脉里，废人一个。", notation: "on_camera" },
  { chapter: "chapter-001", shot: 19, shotId: "sb-chapter-001-019", label: "旁白", text: "十年前那夜，三名金丹境高手围上来，锁灵链缠住剑腕，归元当场折断。剑锋所指，正是那个名叫晏燎的少年。天亮，他本该就走。可他走得了吗？", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 1, shotId: "sb-chapter-002-001", label: "旁白", text: "郁澄心，没有来路的名字。 头巾下三道青蓝水纹，药泥遮住。 祭祀裙、银铃锁在床底。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 2, shotId: "sb-chapter-002-002", label: "旁白", text: "草药是她今早卯时上山采的。 卯时日出前后一刻钟，木行生气最盛。 早一刻太弱，", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 3, shotId: "sb-chapter-002-003", label: "旁白", text: "晚一刻被阳气冲散， 草药便同杂草。 好药自用，中等卖钱， 最差止血草留给矿坑晏燎。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 4, shotId: "sb-chapter-002-004", label: "旁白", text: "十二三岁的晏燎在太一宗矿坑抢饭。 前天夜里生铁划破手背， 青盐渗得伤口烂黑；没喊疼，嚼草敷伤。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 5, shotId: "sb-chapter-002-005", label: null, text: "十一文加药铺底钱，够半斤粗盐、一刀草纸。 老伯，您这猫，两文钱卖给我成吗？ 我拿它试个新药方。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 6, shotId: "sb-chapter-002-006", label: null, text: "那是她留给自己当晚饭的， 但肚子可以再饿一夜， 这小家伙等不得。 来。 不怕。 不伤你。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 7, shotId: "sb-chapter-002-007", label: null, text: "老伯说你在寒潭边捡的，可瞧你的样子， 分明是被人用邪修法子养废了的灵兽。 挑嘴。 她记不起上回对活物说这种废话是哪一天了。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 8, shotId: "sb-chapter-002-008", label: null, text: "煞气入体，普通灵兽轻则毁脉，重则发狂暴毙。 她原想再观察几天； 巫纹绳探到坚韧承煞空窍，可种蛊。 必须马上种蛊，不然这只猫熬不过今晚阵法反噬。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 9, shotId: "sb-chapter-002-009", label: "旁白", text: "替死蛊一枚，仅挡一次死劫， 一劫一条灵兽命。 母亲炼蛊，未及寻主便遭劫， 郁澄心补因果。 寻一头灵兽，剖心种蛊。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 10, shotId: "sb-chapter-002-010", label: "旁白", text: "种入后命数相连， 死劫临头时，它替她死。 巫族祖训慈悲不抢命。 可阿婆临终说，蛊是她唯一烂绳： 攥住手会烂，不攥就沉。 曾以为不会用。", notation: "narrator_bare" },
  { chapter: "chapter-002", shot: 13, shotId: "sb-chapter-002-013", label: "郁澄心", text: "不能断。绝不能断。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 1, shotId: "sb-chapter-003-001", label: "老韩（挤着闷气）", text: "小子，让一让。 慢不得。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 2, shotId: "sb-chapter-003-002", label: "晏燎（扑近）", text: "老韩叔，慢些。 老韩叔。 压住。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 3, shotId: "sb-chapter-003-003", label: "老韩（喘）", text: "别浪费。 不用扶。 小晏。 你。 ……对不起。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 5, shotId: "sb-chapter-003-005", label: "晏燎（垂头）", text: "咳血咳死了。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 6, shotId: "sb-chapter-003-006", label: "老周（下巴一摆）", text: "筐我记你账上，三筐矿石的损耗。 你他娘的手在抖什么？", notation: "on_camera" },
  { chapter: "chapter-003", shot: 7, shotId: "sb-chapter-003-007", label: "晏燎（放软）", text: "冻的。周叔，江风硬。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 8, shotId: "sb-chapter-003-008", label: "老周（拍掌）", text: "老韩家那婆娘前年瘫了， 他这一死，账落到她头上。 明天巳时之前来码头补上， 不然我开春发卖她。 滚去搬筐。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 9, shotId: "sb-chapter-003-009", label: "晏燎（喉头发涩）", text: "……晓得了。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 10, shotId: "sb-chapter-003-010", label: "李先生（搁鞭）", text: "今日抽考。一一过来。 引不上来气者，下月束脩免交，回去。 晏燎。", notation: "on_camera" },
  { chapter: "chapter-003", shot: 4, shotId: "sb-chapter-003-004", label: "晏燎（OS、涩）", text: "剩下的全是债。", notation: "os" },
  { chapter: "chapter-003", shot: 11, shotId: "sb-chapter-003-011", label: "晏燎（OS、闷）", text: "那股气是冷的。是绿的。", notation: "os" },
  { chapter: "chapter-003", shot: 15, shotId: "sb-chapter-003-015", label: "晏燎（OS、清醒的冷）", text: "清醒适合记仇，也适合记路。 记仇不喊，记路不迷。", notation: "os" },
  { chapter: "chapter-003", shot: 18, shotId: "sb-chapter-003-018", label: "晏燎（OS、虚脱的清明）", text: "红的往绿里钻，绿的往红里渗。", notation: "os" },
  { chapter: "chapter-003", shot: 19, shotId: "sb-chapter-003-019", label: "晏燎（OS、惊疑）", text: "十七年了，我身体里头从来没有过「东西」。", notation: "os" },
  { chapter: "chapter-003", shot: 20, shotId: "sb-chapter-003-020", label: "晏燎（OS、静）", text: "屋里没人，不必跪。", notation: "os" },
  { chapter: "chapter-005", shot: 20, shotId: "sb-chapter-005-020", label: "晏燎（OS、屏息）", text: "九、转、衍。", notation: "os" },
  { chapter: "chapter-005", shot: 21, shotId: "sb-chapter-005-021", label: "晏燎（OS、沉）", text: "往南跑。", notation: "os" },
  { chapter: "chapter-007", shot: 13, shotId: "sb-chapter-007-013", label: "玄清子分身（OS、沉）", text: "是奉，不是夺。", notation: "os" },
  { chapter: "chapter-008", shot: 10, shotId: "sb-chapter-008-010", label: "赵德厚（OS、碎）", text: "陈伯是纯人族，不在名册。 我也是祭品。", notation: "os" },
  { chapter: "chapter-003", shot: 21, shotId: "sb-chapter-003-021", label: "V.S.（老婆子、念叨）", text: "镇上这几日要请一位大仙来设阵驱邪， 小孙子今年才能过得安生。", notation: "vs_prefix" },
  { chapter: "chapter-004", shot: 19, shotId: "sb-chapter-004-019", label: "V.S.（舱内声音、平）", text: "都安排好了？", notation: "vs_prefix" },
  { chapter: "chapter-004", shot: 22, shotId: "sb-chapter-004-022", label: "V.S.（舱内声音、无起伏）", text: "先去把镇子吃了。 一炉够了。 开船吧。慢一些。 再让扬州的眼睛多瞎四个时辰。", notation: "vs_prefix" },
  { chapter: "chapter-007", shot: 6, shotId: "sb-chapter-007-006", label: "V.S.（领阵师兄、低）", text: "稳。", notation: "vs_prefix" },
  { chapter: "chapter-008", shot: 3, shotId: "sb-chapter-008-003", label: "V.S.（灰袍人、淡）", text: "赵镇长可保全镇长之位，另赐灵石五百。 三日内答复。 逾期，赵镇长便是余孽同谋。", notation: "vs_prefix" },
  { chapter: "chapter-010", shot: 3, shotId: "sb-chapter-010-003", label: "V.S.（众冤魂、哀）", text: "天亮了没有……", notation: "vs_prefix" },
  { chapter: "chapter-010", shot: 8, shotId: "sb-chapter-010-008", label: "V.S.（众冤魂、细碎）", text: "娘—— 先生—— 天亮了没有……", notation: "vs_prefix" },
  { chapter: "chapter-012", shot: 4, shotId: "sb-chapter-012-004", label: "V.S.（冤魂、断续）", text: "我的孩子呢…… 疼……好疼…… 为什么……为什么是我们……", notation: "vs_prefix" },
  { chapter: "chapter-014", shot: 11, shotId: "sb-chapter-014-011", label: "V.S.（张叔、笑）", text: "拿去甜甜嘴。", notation: "vs_prefix" },
  { chapter: "chapter-014", shot: 12, shotId: "sb-chapter-014-012", label: "V.S.（周先生、缓）", text: "人字好写。 做人难。", notation: "vs_prefix" },
  { chapter: "chapter-015", shot: 6, shotId: "sb-chapter-015-006", label: "灰役（画外、失真）", text: "臭水沟通到这边了。 木牌记在尸坑边。 两个活口掉进旧排污渠，没见尸。", notation: "vo_huawai" },
  { chapter: "chapter-015", shot: 7, shotId: "sb-chapter-015-007", label: "灰役（画外）", text: "再照一遍。 上面交代了，道口镇一个活口都不能留。 脚印、血点、能藏人的破洞，都翻。", notation: "vo_huawai" },
  { chapter: "chapter-015", shot: 13, shotId: "sb-chapter-015-013", label: "灰役（画外）", text: "这里还有夹层吗？ 道口镇工坊全是凡匠破洞，老鼠都比人多。 先拖走，明早再烧一遍。", notation: "vo_huawai" },
  { chapter: "chapter-015", shot: 20, shotId: "sb-chapter-015-020", label: "灰役（画外）", text: "旧排污渠再翻一遍。 尸坑边那块木牌换新的。 日落前烧第二遍。", notation: "vo_huawai" },
  { chapter: "chapter-016", shot: 5, shotId: "sb-chapter-016-005", label: "灰役（画外、短喝）", text: "那边有动静！过去看！", notation: "vo_huawai" },
  { chapter: "chapter-018", shot: 20, shotId: "sb-chapter-018-020", label: "灰役（画外、鼻音低笑）", text: "耗子。", notation: "vo_huawai" },
  { chapter: "chapter-021", shot: 12, shotId: "sb-chapter-021-012", label: "灰役（画外、厉喝）", text: "墙边有气！", notation: "vo_huawai" },
  { chapter: "chapter-1025", shot: 23, shotId: "sb-chapter-1025-023", label: "众教众（画外、随意）", text: "合训那顿酒还欠着，秋天总该补上。", notation: "vo_huawai" },
  { chapter: "chapter-1031", shot: 24, shotId: "sb-chapter-1031-024", label: "计燃真（扛剑无奈转画外低沉）", text: "两个伤号，拆了三间房。 苦日子里，有人还能笑。 这场仗，还有得打。", notation: "vo_huawai" },
  { chapter: "chapter-1045", shot: 20, shotId: "sb-chapter-1045-020", label: "范楚楚（画外、困惑）", text: "这是什么意思？", notation: "vo_huawai" },
  { chapter: "chapter-076", shot: 3, shotId: "sb-chapter-076-003", label: "旁白（平缓、贴画面）", text: "能住。鲁械不看她——坐。别把巫术冻成冰渣。晏燎把手伸过去——给我。鲁械推开——不用。", notation: "narrator_mood" },
  { chapter: "chapter-076", shot: 5, shotId: "sb-chapter-076-005", label: "旁白（贴火、平里带问）", text: "晏燎盯着他手里的铁皮杯——你就不能正常吃东西。鲁械用左边牙含糊地嚼——牙不好。", notation: "narrator_mood" },
  { chapter: "chapter-076", shot: 6, shotId: "sb-chapter-076-006", label: "旁白（低平、贴火光）", text: "晏燎看了她许久，低声——巫千面。巫千面没抬眼——嗯。晏燎看着她——你在想什么？", notation: "narrator_mood" },
  { chapter: "chapter-076", shot: 9, shotId: "sb-chapter-076-009", label: "旁白（低而稳、贴着火）", text: "鲁械盯着火——一盏茶。巫千面应得很轻——嗯。晏燎蹲到她面前——谢了。夜深了，晏燎盯着余烬——鲁械。你刚才看的是铁匠铺。", notation: "narrator_mood" },
  { chapter: "chapter-1008", shot: 23, shotId: "sb-chapter-1008-023", label: "旁白（OS、苍凉）", text: "铁骨出了山门，真正的劫，才刚刚开始。", notation: "narrator_mood" },
  { chapter: "chapter-1020", shot: 1, shotId: "sb-chapter-1020-001", label: "旁白（OS、沉缓）", text: "第303年，春。弇州。 太一宗外门道场。", notation: "narrator_mood" },
  { chapter: "chapter-1020", shot: 18, shotId: "sb-chapter-1020-018", label: "旁白（OS、冷峻转沉稳）", text: "裂痕，就此摆上明面。 天衍弈道暂缴七成，金刚门拖过账期。 墨家机关城回函——无力缴纳。 药王谷最终恢复缴税， 三项签位，当场空着。", notation: "narrator_mood" },
  { chapter: "chapter-1020", shot: 21, shotId: "sb-chapter-1020-021", label: "旁白（OS、凛冽）", text: "种子已发芽，风也来了。", notation: "narrator_mood" },
  { chapter: "chapter-1022", shot: 3, shotId: "sb-chapter-1022-003", label: "旁白（OS、轻）", text: "她的手指攥进石沿霜层，冻得发麻，却感觉不到疼。你还活着。", notation: "narrator_mood" },
  { chapter: "chapter-1022", shot: 8, shotId: "sb-chapter-1022-008", label: "旁白（OS、紧）", text: "她绷紧了身体，指尖在黑曜石上划出一道白痕。他们发现了吗，你还能撑多久。", notation: "narrator_mood" },
] as const;


describe("82 行回归语料:通道判定与提示词拆行同源(AC2)", () => {
  for (const row of CORPUS) {
    it(`通道 ${row.shotId} ${row.notation}${row.label === null ? " (无标签行)" : ` ${row.label}`}`, () => {
      const split = splitStoryboardSpeechLine(corpusLine(row));
      if (row.label === null) {
        expect(split.label).toBeUndefined();
      } else {
        expect(split.label).toBe(row.label);
        expect(classifyDialogueChannel(split.label!)).toBe(row.notation === "on_camera" ? "on" : "off");
      }
    });
  }

  const shots = new Map<string, string[]>();
  for (const row of CORPUS) {
    const list = shots.get(row.shotId) ?? [];
    list.push(corpusLine(row));
    shots.set(row.shotId, list);
  }
  for (const [shotId, lines] of shots) {
    const rows = CORPUS.filter((row) => row.shotId === shotId);
    it(`组装 ${shotId}:画外/旁白行不入 <d> 块;张嘴行逐字在场`, () => {
      const { prompt } = buildShotH3Prompt(
        { videoDesc: `Regression shot ${shotId}`, lines: lines.join("\n"), durationSec: 6 },
        "full",
      );
      const dBlocks = [...prompt.matchAll(/<d>[\s\S]*?<\/d>/g)].map((match) => match[0]);
      for (const row of rows) {
        if (row.notation === "on_camera") {
          expect(prompt).toContain(row.text);
        } else {
          for (const block of dBlocks) expect(block).not.toContain(row.text);
        }
      }
    });
  }
});

/**
 * 两层同口径(AC3/R3):对语料每一行,选声层 parseStoryboardSpeech 与提示词层
 * splitDialogueLines 给出相同的标签与正文(=共享切分 splitStoryboardSpeechLine 的
 * label/text);无标签整行提示词层 speaker 记空串、选声层按惯例记「旁白」,同为旁白。
 * 并钉记法→提示词层桶的映射(design「用例对照」)。
 */
describe("两层同口径(AC3):选声层解析与提示词层拆行对同一行给相同标签与正文", () => {
  // 1201 U-A5(用户裁定「内心独白配音用旁白嗓子」):OS 记法=内心独白→narrator 桶(旁白声线);
  // 「画外音/画外」记法=画外人声(另一角色在画外说话)→仍 offscreen(角色本人声线)。
  // 两个桶口型行为相同(都不进 <d> 块、无人张嘴),差别只在配音声线。
  const bucketByNotation: Record<string, "character" | "offscreen" | "narrator"> = {
    on_camera: "character",
    os: "narrator",
    vo_huawai: "offscreen",
    narrator_bare: "narrator",
    narrator_mood: "narrator",
    vs_prefix: "narrator",
  };
  for (const row of CORPUS) {
    it(`同口径 ${row.shotId} ${row.notation}${row.label === null ? " (无标签行)" : ` ${row.label}`}`, () => {
      const line = corpusLine(row);
      const split = splitStoryboardSpeechLine(line);
      const h3Split = splitDialogueLines(line);
      const all = [...h3Split.character, ...h3Split.offscreen, ...h3Split.narrator];
      expect(all).toHaveLength(1);
      expect(h3Split[bucketByNotation[row.notation]]).toHaveLength(1);
      expect(all[0].text).toBe(split.text);
      // 提示词层无标签行 speaker 为空串,对齐共享切分的 label undefined
      expect(all[0].speaker === "" ? undefined : all[0].speaker).toBe(split.label);
      // 选声层:同一行解析出的 speaker/line 与共享切分一致
      const voice = parseStoryboardSpeech(line, "");
      expect(voice).toHaveLength(1);
      expect(voice[0].line).toBe(split.text);
      expect(voice[0].speaker).toBe(split.label ?? "旁白");
    });
  }
});
