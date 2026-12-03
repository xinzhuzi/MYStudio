# 预检调研说明(2026-11-28,规划阶段只读预检;执行者=ZCode「第一章视频」会话)

本目录是规划的证据面。所有结论来自直接读数据家 `/Users/zhengbingjin/Project/IP/MA` 的存盘与产物,读法与结果如下;正式执行时逐项重跑,不凭本说明下结论。

## 文件

- `drama_chapter-001_1013.md`:剧本文件副本(数据家 novel/drama/chapter-001_漫剧.md,2026-10-13,四场 15 镜)。
- `scriptDraft_v2_1027.md`:剧本草稿 v2 副本(应用工作数据 agentWorkData key=scriptDraft,2026-10-27 13:48;19 镜台词的直接来源)。
- `directorPlan_1013_1828.md`:导演计划副本(agentWorkData key=directorPlan,2026-10-13 18:28,五场)。
- `storyboards_19_text_dump_1128.txt`:19 镜现行文字面(时长、情绪、场景视角、关联资产、空间关系、画面内角色与道具、台词、口播、画面提示词、视频描述)。

## 读法

- 三份文字:直接读上述副本。agentWorkData 的读取位置是 `store/studio-workflow/chapters/chapter-001/agent-work-data-001-5d78e8b7.json` 的 `state.agentWorkData[]`(20 条,按 key 与 createdAt 取最新)。
- 19 镜:`store/studio-workflow/chapters/chapter-001/storyboards-001-ed91bc41.json`、`002-4f62d90c.json`、`003-f66086c7.json` 的 `state.storyboards[]`,按 index 排序。
- 逐句比对:把每镜 `line` 去掉「角色(语气):」前缀后按。!?;切句,去标点后在剧本文件/草稿 v2 里做子串查找。
- 小说依据:`《道劫》/5.正文/01.劫起微尘/1_断剑为谁而鸣.md` 正则查关键词与上下文。
- 配音结构:每镜 `shotAudioBindings`(长度恒为 1)、`speaker`、`speakerId`、`voiceStyle`、`ttsSpokenText`、`audioRef`。
- 视频门禁:`python3 apps/build/scripts/campaigns/ch001_video_gate_1125.py --all-shots`(只读)。

## 要点(详见 prd.md 的 Background)

1. 三代文字稿互不一致:剧本文件(10-13)→ 草稿 v2(10-27)→ 现行台词(10-28 耳感重写)。导演计划停在 10-13 的五场结构。
2. 现行台词里 S03、S06、S15 各有一段话挂错了说话人(分别是小杂役的求饶、铁山的怒斥、旁白式比喻)。
3. **配音结构**:19 镜每镜只有一条配音绑定;抽查 S03 的 `speakerId`="narrator"、`voiceStyle`="电影级中文旁白…",`ttsBackend`="qwen-coldstart-multi"。即整章由一个旁白声念台词,没有按角色分人声。所以「挂错说话人」的危害是听不出换人,不是嗓音错配;修法要据此设计(执行前把 19 镜的 speakerId/voiceStyle 全量读一遍再定)。
4. 与小说的出入:「残心锁命诀」「四十载灵气锁死经脉」有正文依据;「废人一个」「又是一烫」「火星」正文里没有;S19 加回了 v2 刻意删掉的「锁灵链缠住剑腕」。
5. 语速粗算(口播字数÷镜长):S05 5.1、S07 5.2、S16 5.2、S06 4.7 字/秒,高于 v2 的镜级门 4.6;待按真实配音时长复核。
6. 位置:场景语义与场次一致;参考清单是旧一代(S05–S11 仍指金水河码头,S05–S08 的角色参考仍是赵四/小杂役)。「道口镇当铺街」与「顺风街当铺」两个名字并存。
7. 分镜图片:S16 独孤剑尘手里有出鞘的发光刃(违「归元不露形」);带道具的镜用的是换图前的旧道具设计;S18 弟子入画(剧本为画外声)。
8. 视频门禁:G2–G4 过,G1 因 18/19 镜无人审不过。
9. 衍生资产:缺 3 件(断臂散修变体、金水河·夜雾客栈窗景、碎灵石三态),候选图与脚本在数据家 `backups/store/ch001-derived-assets-1128/`。
