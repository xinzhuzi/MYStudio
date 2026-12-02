# B 役装机版 UI 走查(1201 21:0x–21:3x;主会话 CDP 驱动装机版,用户令「现在就直接做」)

## 一、装机包

- `build-mac.sh`(唯一入口,`MANYYING_ALLOW_APP_LAUNCH=1` 用户亲口授权):`build_exit=0`;装机冒烟 `desktop-smoke-report.json ok=true`(routes=6, workflowE2E=ok);`installed signature matches`;冒烟 App 已退。
- 独立复核:`codesign --verify --deep --strict -R "=anchor apple generic and identifier "com.my.manying-studio" and certificate leaf = H"1CBD97974CA484ED534353BB1F651CFC8EC03973""` = valid(钉值=钥匙串实值);asar 21:00:40;解包 `out/` 下 6 个本役特征串全命中(`isInnerMonologueLabel`/「视频待审」/「只描述声音本身」/`resolveLandingAudioMix`/`storyboardH3DispatchIssues`/`reviewStoryboardVideo`),负对照串 0。
- **AC11 装机包本体**:✅ 装机版已含 B 役全部代码(此前 15:32 的包不含 19:32 的 U-A5/U-A6)。

## 二、AC3 审片界面在位(装机版实证)

- 路径(实测):首页点项目卡「道劫」→概览页「STAGE // 07 后期制作」卡「进入阶段」→工作台页「单镜生产总览 · 19 个分镜 · 0 个视频 · 19 个旧版可看 · 0 个画面 · 19 个旁白配音」→下方「分镜投视选连续性人审引擎」面板→右栏「分镜镜审」区。
- DOM 读数:`[aria-label=视频待审]` 在位,视口 (1590,515) 284×20,`display:flex/visibility:visible`;紧邻下一区 `[aria-label=图片人审]` (1590,547)——与代码(`VisualContinuityReviewPanel.tsx:326-345` 审片区在图片人审区正上方)一致。无待审时折叠为徽标「视频待审 0」不占版面(design §7.1)。
- 截图:`ac10-installed-shots/02-workbench-pending0_thumb.png`(工作台全页:镜号条 01–19、当前镜预览、「重生成视频(H3)」按钮、台词区长括注「赵四（凶横；音量不高却笃定，字字砸实）」完整显示)、`03-pending-section_thumb.png`(人审面板全貌)。
- **未验**:有待审片时的列表行/对比/截帧/清单/驳回原因/回退(见三)。

## 三、AC10 UI 全链——Mac 装机版结构性不可达(如实)

- 前置已做:快照 `20261201-212304-snap`(12409 文件校验过);应用内点「重生成视频(H3)」(S01,在役 ver 12)。
- **真鼠标事件(CDP `Input.dispatchMouseEvent`)一发即进**:按钮转圈→toast `S01 H3 重生成失败:引擎拒绝工作流:{'7': {'errors': [{'type': 'value_not_in_list', 'message': "vae_name: 'minimax_h3_video_vae_fp16.safetensors' not in list"}]}}`。
- 根因(引擎 object_info 一手):**Mac 引擎 VAELoader 仅 2 个 VAE(无 H3)**;Windows 引擎 13 个(含 `minimax_h3_video_vae_fp16/int8`、audio/image VAE、taeh3)。Mac 出不了 H3 视频=既定分工(Mac=图+音频,H3 视频在 Win),非本役缺陷。
- 后果:无片→无待审候选→审片区的列表/对比/驳回/提升/回退在 Mac 装机版**无料可验**。替代入口均不可达:导演台导入走引擎 `/my_daoyan/chapter_videos`(Mac 引擎无 p3 产物);store 不挂 window、`reviewStoryboardVideo` 是唯一人审写入口(设计上不许绕 UI)。
- **存盘写入自证(1201 23:1x 更正)**:S01 在役 ver 12 / mediaRef video / h3-baked 前后相同、待审恒 0、`store_snapshot_guard.py audit` 一致(12404/12404)——这三条成立;但我当时据此写的「零写存盘」**不准确**。23:1x 用 Windows 上的 20:5x 清单原件(c47048bd)对拍生产现值(5b43a100,mtime 21:27:13)坐实:这次走查让**应用自己**写了 4 个分片——①`storyboards-001`:S01 行新增 `h3DescEn`(点「重生成视频(H3)」先过 A 役英译步骤,`ensureShotH3DescEn` 落字段后才被引擎拒;应用正常行为);②`production-tracks-001`:S01 所在轨的派生 `sourceFingerprint` 随之更新;③`storyboards-002`:state 零差异,仅重序列化换哈希名;④`core`:`workflowConfig.workflowStage` storyboard→workbench(界面态)。教训:核「存盘有没有被写」要拍清单哈希+全分片名对拍,不能只看目标行的版本号。连带:Windows 清单仍为 c47048bd,落后 Mac 这 4 个分片(见父任务台账)。
- 两条方法论教训:①CDP 合成 `dispatchEvent(click)` 与完整指针序列**都不触发 React onClick**(按钮转圈/错误 toast 零出现,像「按钮坏了」)——**必须用 `Input.dispatchMouseEvent` 真鼠标事件**,否则假阴性;②「没反应」第一动作读引擎 object_info 与应用 toast,不猜 UI 缺陷。
- **AC10 在 Windows 装机版可验**(引擎有 H3 VAE);但 Win UI 远程验证=像素硬墙(Session 0),须坐 Win 跟前的用户亲操作 L1–L7。
