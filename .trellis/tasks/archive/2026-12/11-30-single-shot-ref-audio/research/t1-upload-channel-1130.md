# T1 上传通道实弹结论(转写存照,1130)

> provenance:本档为**宿主派发下发的 T1 实弹结论转写**(T1 轮实弹由派发侧执行;本档转写时点=2026-12-01 终局挂账轮,转写人未在本会话复跑 curl——以下读数以 T1 下发原文为准,非转写会话自证)。implement.md T1.5「结论记入 research/」由本档兑现。

## 1. 通道复用定谳

**wav 走既有 `/upload/image` 通道可行,复用定谳**:

- 探测 wav `POST /upload/image`(multipart,`overwrite=true`)→ **200**,回包 JSON 含 `name`(按文件名落引擎 input 目录)。
- **LoadAudio 目录即时收录**:上传成功后 LoadAudio 即可按该名取用(input 目录 audio/video 内容类型识别,ComfyUI `nodes_audio.py` 既有口径),无需受控直拷备选路。
- 设计侧含义:design.md「上传通道」节的备选(受控直拷引擎 input 目录)**不启用**;组装器 images 通道音频条目 `{ key: "1005.audio", name, b64 }` 的复用路线(T2 已落地)即为正典。

## 2. 引擎地址勘误

- **正典引擎地址 = `192.168.0.101:17000`**。
- **17001 = 探错端口误判,勘误**:此前轮次/implement.md T1.2-T1.3 示例与部分会话记录中的 `:17001` 为探错端口误判,以其后实弹可达读数为准校正为 **17000**(本档为勘误存照位;implement.md 本体属任务档,不在本挂账轮改写范围,引用该命令时以本节为准)。

## 3. object_info 读数

- **双节点 `/object_info` 均 200**:LoadAudio 与 MiniMaxH3NativeAudioLock 两节点注册在册、引擎侧可查询(200 读数=T1 下发原文)。
- 组装器注入面(T2,已落地)据此成立:`1005 LoadAudio` + `1063/3045 MiniMaxH3NativeAudioLock` 三节点动态注入,锚点接线照 design §节点与接线契约。

## 4. 错题集引用位(AC7)

- **引用位**:`docs/错题集/运维错题集.md`(运维册;implement.md T6.3 口径「新坑=T1 通道结论」归运维册)。
- 条目要旨(待错题集轮主落笔,本档只留引用位):①wav 经 `/upload/image` 通道可走(引擎 store_image_upload 无内容类型校验,按文件名落 input 目录)——「通道名像图片专用」是错觉,勿自造直拷旁路;②**端口勘误刻碑**:17001 为探错端口误判,正典=192.168.0.101:17000,探活先对端口号再判「引擎挂了」(与铁律10「诊断第 0 步=读日志,禁拿状态快照/侧信道拼图冒充结论」同向)。

## 5. 关联面

- 组装器:`apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts` `injectSancaiAudioRef`(images 追加 `1005.audio`,audioRef 缺省=零注入)。
- 调度层:`use-storyboard-h3-video-batch.ts` audioRefDrive→resolver→audioRef。
- 待办衔接:T5 实弹(S03 候选制)按本档通道复用结论发车;AC1/AC2 机器门读数另落 T5 档。
