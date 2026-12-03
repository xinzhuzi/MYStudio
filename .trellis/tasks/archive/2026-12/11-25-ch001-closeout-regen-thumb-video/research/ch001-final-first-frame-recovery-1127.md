# 11-27 首章定稿引用恢复核账

`ch001_video_gate_1125.py --shot 8 --all-shots` 在 17:02:33 退出 1。生产 manifest 登记的 3 个分镜分片均在，19 镜的 `mediaRef.path` 都指向本地已经不存在的 `workflow-images/chapter-001/storyboard-1027/`。G1、G2 因此失败，G4 报出旧目标父目录不可写（该目录不存在）；G3 通过。19 镜当前分片均无 `imageReview`。

19 张/19 张终版 PNG 均在 `/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/`。各自的归档副本与工作流产物字节 SHA-256 一一相同。保留终版原图，恢复应用引用需同时核对对应分镜、首帧、正式成图节点与素材条目。

Mac 01:50 换清单前的备份 `backups/store/mac-original-manifest-0150-1127/manifest.json.bak-1127` 登记了旧 Mac 的 3 个分镜、3 个图工作流分片及 1 个素材分片。这 7 个原名分片在 Mac 当前库、Win 当前库和 Win `backups/store/win-orphan-shards-1127/` 均未找到。Mac 确有一份 S08 修件前的分镜分片备份及两份素材备份，可用作恢复证据。现行 19 个图工作流中，只有 S11 的 ID 与终版文件所属工作流相同，且成图节点仍指旧文件；其余 18 镜需找回原流程或按现有契约重建并验证。此次仅恢复映射和证据，生产库待恢复。

## 17:16 来源指纹复核

按 manifest 精确读取三份分镜分片和两份图工作流分片。现行 19 镜均 `stale=true`，重算来源指纹 19/19 不等于磁盘记录，图工作流按 `target.id` 能各自找到唯一对应镜头，但 `targetSourceFingerprint` 0/19 匹配现行镜头。18 镜无可直接使用的 `imageWorkflowId` / `imageWorkflowNodeId` 对；S11 的现有节点仍绑定旧图。旧引用直接换成现图路径不能令分镜恢复为可发车状态。

旧备份 `storyboards-002-a047fa27.json.bak-s08dugu-1126` 覆盖 S08–S14，7/7 当时的来源指纹可重算复现。与现行记录比较，S08/S09/S14 更改时长及台词，S10 更改时长、台词及说话人，S11 更改台词及说话人，S12 更改台词，S13 更改时长。此表按当前 `storyboardSourceFingerprint` 输入字段核对，七镜的画面提示和视频描述文本一致。Mac 项目 `backups/store/` 与首章分片目录再次按七个原名及其备份后缀检索，均无原件。

恢复定稿时，以当前用户认可的分镜内容为准。可先在离线副本中验证原图登记连通性：按镜头 ID 唯一绑定现有图工作流目标，在成图节点、素材条目和分镜 `mediaRef` 三处核对同一个文件和 SHA-256；保留历史来源信息和待核状态。把图作为当前终版需要逐镜确认与现行内容相符，随后用工作台的人审入口确认。保留现行台词、时长、说话人和原有过期证据，避免旧备份回滚新版内容或通过改指纹把旧产物标成新产物。

| 镜头 | 归档副本 | SHA-256 | 终版产物相对路径 | 原工作流 ID 是否在当前清单 |
| --- | --- | --- | --- | --- |
| S01 | `S01-lens-v3.png` | `1d71f774fbde30c2c1b45d44e40ad6ba21529b06e4e6d95f742c2d4dd51eebed` | `image-flow-1794714106724-1s4e04/gen-gen-1794765565020-fxk7cx-分镜-1-成图-lens-v3-final.png` | 缺 |
| S02 | `S02-lens-final.png` | `7d2374078f2886f0a76e311136e81faef5936587369821a7de7bcbaaded685ce` | `image-flow-1794714246462-8f6dgu/gen-gen-1794777000000-s02fin-分镜-2-成图-lens-final.png` | 缺 |
| S03 | `S03-dugu-final.png` | `42146484cdf731f4d55d3315e0e5efa9b035fffd52f6bbbb039ffd30b0b6bbb4` | `image-flow-1794714249744-emimvr/gen-gen-1795549111835-s03regen-分镜-3-成图-dugu-final.png` | 缺 |
| S04 | `S04-dugu-final.png` | `d42c15b414af3df9ad3217db4c96fa3d1cd75b29d22f8b291a1272a7ff7a7dfe` | `image-flow-1794714254090-ctxdc8/gen-gen-1795545404555-s04regen-分镜-4-成图-dugu-final.png` | 缺 |
| S05 | `S05-lens-final.png` | `91db0d3c9ecc7b4ea695f8a4e8dece49cd055184181ae2255d2dd2c7282419d2` | `image-flow-1794714257560-fs031i/gen-gen-1795423302622-s05fin-分镜-5-成图-lens-final.png` | 缺 |
| S06 | `S06-lens-final.png` | `072cf5390a7c132b9c4bb4c95b8dedccc6054d155f4f6509d2c214b2101fe668` | `image-flow-1794714262677-489wdm/gen-gen-1795423302631-s06fin-分镜-6-成图-lens-final.png` | 缺 |
| S07 | `S07-lens-final.png` | `9f108605ab4af3fe24254d8cb18c2597d7bd6ccec8f59bc569967e1b2e948466` | `image-flow-1794714267129-ndxglu/gen-gen-1795410177772-s07fin-分镜-7-成图-lens-final.png` | 缺 |
| S08 | `S08-dugu-final.png` | `f1e6df3344fdcd42185168e1fa73a738efb9aa7acbb31408345371ddfd064be6` | `image-flow-1794714270765-bxde78/gen-gen-1795650407754-s08regen-分镜-8-成图-dugu-final.png` | 缺 |
| S09 | `S09-dugu-final.png` | `be461d2ce0d8e3a3d5a06a40103069c9c91c2bb690ca4724bfbaa143ef7a8cd4` | `image-flow-1794714274495-dj1ei0/gen-gen-1795549111835-s09regen-分镜-9-成图-dugu-final.png` | 缺 |
| S10 | `S10-dugu-final.png` | `88c3aa4fc82beafc5dbc51c38b3986498f31f925a1edda975785abbed5c1b1f9` | `image-flow-1794714279328-xcdciz/gen-gen-1795545404555-s10regen-分镜-10-成图-dugu-final.png` | 缺 |
| S11 | `S11-dugu-final.png` | `4160768facd3610b935c01506ff259645e6b72b2a4f8321b48d8c8fd8b0ebca3` | `image-flow-1788002090504-be0p2z/gen-gen-1795636432670-s11regen-分镜-11-成图-dugu-final.png` | 有（成图节点仍指旧图） |
| S12 | `S12-dugu-final.png` | `f5b96dbb866d7182bbcd30a47325b8b3b3e80bd14e9d3adb01f119d4005c2299` | `image-flow-1794714289456-8ux94u/gen-gen-1795577756972-s12regen-分镜-12-成图-dugu-final.png` | 缺 |
| S13 | `S13-dugu-final.png` | `07a2bb72a6aa21bfabe770bf8c614a7e1269fc5ef07242bb553f3613ff7f9582` | `image-flow-1794714294579-uc44fz/gen-gen-1795574829468-s13regen-分镜-13-成图-dugu-final.png` | 缺 |
| S14 | `S14-dugu-final.png` | `becfa2e53439edd9a19d49bfed5d6249e1258a5f2792e52f87630989ba5b3706` | `image-flow-1794714301261-t81h25/gen-gen-1795569350598-s14regen-分镜-14-成图-dugu-final.png` | 缺 |
| S15 | `S15-dugu-final.png` | `5b9ea99fc9901b8ab273cf9932c9787a7fb65b23a4d1e3abfacef1263601eb1a` | `image-flow-1794714307808-m6cgt8/gen-gen-1795577756972-s15regen-分镜-15-成图-dugu-final.png` | 缺 |
| S16 | `S16-dugu-final.png` | `126785880ffe0ce99925e659b1f26f4df7b5f7b92c070321bd772d89442f96b3` | `image-flow-1794714312685-fuu590/gen-gen-1795545404555-s16regen-分镜-16-成图-dugu-final.png` | 缺 |
| S17 | `S17-dugu-final.png` | `7b047e1436e5924dffd9c8000ade23d67662a9e9dcf44f39b5b240cdcae77769` | `image-flow-1794714317397-pwfqua/gen-gen-1795545404555-s17regen-分镜-17-成图-dugu-final.png` | 缺 |
| S18 | `S18-dugu-final.png` | `49ccfc7db91b198ae2d6905c0eba813fc7666254a336f33438942ce231c92bce` | `image-flow-1794714322747-l43nrw/gen-gen-1795545404555-s18regen-分镜-18-成图-dugu-final.png` | 缺 |
| S19 | `S19-dugu-final.png` | `795b1a38c46f746c37aa7294da9f8c8f86fccdf9ab1dc079683c2978df8d7425` | `image-flow-1794714327695-6hrpk6/gen-gen-1795545404555-s19regen-分镜-19-成图-dugu-final.png` | 缺 |
