# T11 实弹前置读数(1201,宿主只读扫描;发车前由实弹施工员复核)

## 引擎端口(单源,只读)

- 引擎家 manifest `engine.port=17000`(launchArgs 含 `--output-directory E:\IP\漫影工作室\comfyui\output --enable-cors-header`);Mac 侧桥发现序 `comfyui_bridge.bridge_url`(remote-engine.json → env 覆写 → manifest port → 17598)。SRC-18 口径:禁按记忆端口探。
- 上一役(11-30-single-shot-ref-audio)实测:LoadAudio/MiniMaxH3NativeAudioLock 已注册;`POST /upload/image`(multipart `image`+`overwrite=true`)收 wav。

## 三支镜输入(存盘分片 chapters/chapter-001/storyboards-002-0738a420.json,只读)

| 镜 | 台词行(逐字) | 时长 | 图片人审 | 现行 h3AudioPolicy/audioMix | 画面描述 |
|---|---|---|---|---|---|
| S12 `sb-chapter-001-012` 仅旁白 | `旁白：灵气，自己朝他身上去了。灯不晃，风不响。不是他在配合天地，是天地，在配合他呼吸。` | 11s | approved | ambient / 未设 | 独孤剑尘缓步后行、停驻凝望角落;晏燎盘坐不动、呼吸与灯焰同拍 |
| S10 `sb-chapter-001-010` 张嘴 | `独孤剑尘：灵气，沉在下头。吸气，舌尖轻顶上膛。从鼻进去，过喉咙，往肚脐下面三寸走。走不动？停。别硬压。` | 12.3s | approved | full / h3-baked | 独孤剑尘捏笔落灰、抬腕一笔到底、笔断不乱、转身开讲 |
| S08 `sb-chapter-001-008` 画外角色声 | 存盘行=`独孤剑尘（低哑）：这双手，使了半辈子剑——如今，连一柄断剑，都握不稳。`(无 OS 标记);实弹按 design 用测试专用行 `独孤剑尘（OS、低哑）：`+原句,**只在 runner 内存对象,不写存盘** | 7s | approved | full / mixed | 独孤剑尘平穿街面、低头看手、不停步离画 |

- 三镜 `mediaRef.kind` 现为 video(已出片在役);首帧图路径在镜行的 keyframes 字段(上一役 S03 runner 同款读法),实弹前只读解析。
- 三镜在役视频与存盘分片全程不碰;候选落 `IP/MA/three-artifacts/12-01-dialogue-audio-architecture/`(新目录,不写 store/)。
- 长跑注意(上一役教训):子代理起的进程在运行结束时会随沙箱清场被杀(引擎侧继续跑完但无人收账)——runner 须脱离会话(nohup/setsid)或分段提交、由脚本轮询引擎 `/history/<prompt_id>` 收账。
