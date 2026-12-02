# 取证笔记 B(1202;只读取证员;零 GPU、零写库、零起应用)

范围:F=第 6 项(实弹节 L6「通用编辑不改写 videoReview」)的做法;G=第 7 项(「断臂散修」正视图悬空引用)的定位与补图路线;外加现场只读核对。
本文所有结论都来自本会话亲眼读到的源码/文件或亲自跑的只读命令;没查到的写进「没查动的」。

---

## 一、F:一条「不用 AI 模型、不用引擎画布」的普通编辑入口

### F1 通道全貌(引擎侧栏 → 宿主 → updateStoryboard)

| 环节 | 位置 | 事实 |
| --- | --- | --- |
| 服务端入口 | `apps/backend/image_gen/server.py:1107-1120` | `POST /comfy/bridge/actions` → `bridge_actions.submit(kind, note, origin_project_id=payload.originProjectId, origin_episode_id=payload.originEpisodeId)`;ValueError → 400 `bridge-actions-invalid` |
| 取件/确认 | `server.py:1121-1134` | `GET /comfy/bridge/actions?cursor=`→`list_since`;`POST /comfy/bridge/actions/ack`(ids 必须是正安全整数列表) |
| 鉴权 | `server.py:422-444` `_authorized` | `Authorization: Bearer <token>` 或 `X-Manaying-Image-Token`;带了 `Origin` 头而 CORS 不认则拒(curl 不带 Origin 不受影响) |
| 白名单 | `apps/backend/comfyui/bridge_actions.py:27-66` `ALLOWED_KINDS` | 含 `set-audio-mix`(:56,note=shotId\|value)、`auto-bind-assets`(:50)、`keyframe-extract`(:53)等 |
| submit 约束 | `bridge_actions.py:81-115` | ①kind 必须在白名单;②`originProjectId`/`originEpisodeId` 必须是非空字符串(:88-91),否则 400;③note 截到 2000 字(:92);④同 kind+同 origin 未消费动作去重:返回 `duplicate:true` 并更新 note(:97-103);⑤队列上限 20(:67,:104);⑥纯内存不落盘(:8-9) |
| 宿主包装 | `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:270-360` `consumeSidebarActions` | 把动作按 kind 映射到 `sidebarActions` 钩;`myScope === "models"` 时一律不处理(:288);`"set-audio-mix"` → `actions?.onSetAudioMix`(:321) |
| 消费真身 | `apps/frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.ts:71-167` `consumeComfyBridgeActions` | 每次都 `getBridgeActions(0)`(:76);**项目/章不匹配的动作滞留不执行、不确认**(:103-110,一次性 toast+warn 日志「制作动作未执行…动作已保留,切回对应章节后会自动执行」);派发前先落收据 `localStorage["mystudio-comfy-action-receipts-v1"]`(:26,:41-44,:118-127);派发即记日志 `comfyAction.dispatch`(:132-142) |
| 客户端 | `apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts:948-959`(取)/`:960+`(确认) | 走 `comfySidecarRequest`,令牌由客户端自带 |

### F2 消费器比对的「项目/章」是什么

`ComfyCanvasStudio.tsx:371-372`(每个 tick 起点):

- `actionProjectId = useProjectStore.getState().activeProjectId`
- `actionEpisodeId = tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1"`

所以 POST 的 `originProjectId` 必须 **逐字等于应用当前活动项目 id**,`originEpisodeId` 必须等于当前制作章 id;否则滞留(不执行、不报 400)。
1201 克隆的读数:`originProjectId=49dce4c1-64b1-42de-85c2-9f266698aec4`、章 `chapter-001`(`research/live-fire-1201/l5-store-after-promote.txt` 的 mediaRef 路径与分片路径 `chapters/chapter-001/storyboards-002-eaf15b9e.json`)。执行时要现读,别照抄。
只读取法:`GET /comfy/bridge/storyboards` 的快照带 `originProjectId`(`apps/backend/comfyui/bridge_sidepanel.py:122-130`),每 5 秒被宿主推送一次。

### F3 哪些 kind 最终会调 updateStoryboard(= 通用写手)

| kind | 链路 | 要不要 AI 模型/引擎画布 | 证据 |
| --- | --- | --- | --- |
| **`set-audio-mix`** | `studio/index.tsx:381-386`:`note.split("\|")` → `useStudioStore.getState().updateStoryboard(shotId, { audioMix })` | **不要**。纯 store 写 | 一手 |
| `auto-bind-assets` | `index.tsx:341-343` → `storyboardAssetBinding.start()`;`storyboard-asset-binding.ts:812,934` 有 `updateStoryboard(id,{assetBindings})` | 没读全 start() 到 :812 之间的路(推断会写) | 推断 |
| `keyframe-extract` | `index.tsx:364-380` → `saveVideoFramesAsKeyframes`(`lib/comfyui/storyboard/shot-keyframe-extraction.ts:229`) | 该文件不在「直接调 updateStoryboard 的文件」名单里(rg -l 结果),是否经别的 slice 写盘没查 | 未定 |
| 其余(generate-*、h3-*、generate-shot-image、open-shot-image、edit-doc…) | 各自钩子 | 要模型/要画布 | 未逐个读 |

`audioMix` 的合法取值:`apps/frontend/types/studio-storyboard-types.ts:292` `"h3-baked" | "tts-stack" | "mixed"`;`onSetAudioMix` 只做类型断言、不校验值(`index.tsx:385`),所以 note 里必须自己写对。
`updateStoryboard` 剥离 `videoReview`:`apps/frontend/stores/studio/storyboard-slice.ts:253-259`(`:257` `videoReview: _ignoredVideoReview` 被解构丢弃,只剩 `...safeUpdates` 进 `mergeStoryboardReplacement` :268)。

### F4 引擎未启动时是否照样每 5 秒轮询——是(源码+1201 实测两证)

- 源码:`ComfyCanvasStudio.tsx:364-446` 这个 effect 的唯一闸门是 `if (!hasBridge) return;`(:365);`hasBridge = Boolean(client)`(`components/panels/settings/comfy-engine/useComfyEngineSettings.ts:146`),`client = useMemo(() => getComfyEngineClient(), [])`(`ComfyCanvasStudio.tsx:253`)。**整段没有任何「引擎在跑」条件**;`window.setInterval(() => void tick(), 5000)`(:441);tick 里无条件依次做 `consumeComfyBridgeWritebacks`(:427)和 `consumeSidebarActions`(:429),`isActive` 只看项目/章没变(:429-431)。
- 挂载:`studio/index.tsx:462-477`,`TabsContent value="storyboard" forceMount … data-[state=inactive]:hidden` → `<ComfyCanvasSwap autoOpenOverview myScope="workflow" sidebarActions={sidebarActions} …>`(:475)——切到别的页签只是隐藏,组件还在、轮询照跑。
- HEAD 版同逻辑行号:`git show HEAD:…/ComfyCanvasStudio.tsx | grep` → `:278` set-audio-mix 映射、`:315` hasBridge 闸门、`:377`/`:379` 两个消费腿、`:391` 5000ms 定时器。
- 实测旁证:`research/live-fire-1201/README.md` §三 L2——1201 全程「不启动引擎」,回写 4 秒内被消费并确认;那一腿(:427)与动作腿(:429)在**同一个 tick 函数**里。
- 如实:本会话没起应用,「引擎未启动时动作腿真的消费了」是源码推断+同 tick 的回写腿实测,动作腿本身没有实跑读数。

### F4 附注:读的文件里有别的会话未提交改动

`git -C … status --porcelain` 显示 ` M`:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx`、`apps/frontend/components/panels/studio/index.tsx`、`apps/backend/image_gen/server.py`(三件都是他会话在途)。看过 diff:ComfyCanvasStudio 的在途块是第四期 P5a(`workbench-open-studio`/`workbench-export`),**不碰**轮询 effect 和 `set-audio-mix` 映射;index.tsx 的在途块是 P5a 的 `onEditingUpdated` 订阅,不碰 `onSetAudioMix`;server.py 在途 60 行没逐行读。所以本文行号是工作树行号,HEAD 行号有偏移。

---

## 二、第 6 项(L6)在冒烟克隆里的逐步做法(待执行;本会话只查不做)

前提读数(1202 10:1x 本机只读核):
- Mac 上漫影工作室**没在跑**:`pgrep -fl "漫影工作室.app"` 空、`pgrep -x 漫影工作室` 退出码 1、`lsof -nP -iTCP:17595 -sTCP:LISTEN` 空、`pgrep -fl "ComfyUI|comfyui"` 空。
- 旧克隆已不在:`ls -ld /var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-*` → no matches(1201 那个克隆已按配方第 7 条收掉)。
- 外接盘在:`/dev/disk6s3 on /Volumes/郑冰津 (exfat…)`;`/Volumes/郑冰津/MA/快照/` 下现有且只有一份 `20261202-095249-thumbnail-fix-postpackage`(他会话今早 09:55 拍的)。
- 两支候选片在:`/Users/zhengbingjin/Project/IP/MA/three-artifacts/rootfix-1201/video-gate/candidates/b-s08-normal-seed42.mp4`(19,940,447 字节)、`b-s08-broken-seed42.mp4`(14,722,313 字节)。
- 生产清单文件名:`/Users/zhengbingjin/Project/IP/MA/store/studio-workflow/manifest.json`。

步骤(命令一律绝对路径;`<克隆>`=`$TMPDIR/mystudio-project-workflow-run-XXXXXX`,`<pid>`=克隆里的项目 id):

0. **开工前三读数(生产库零写的「前」)**:
   - `shasum -a 256 /Users/zhengbingjin/Project/IP/MA/store/studio-workflow/manifest.json` → 记 A1。
   - `python3 -I` 读 manifest.json,把全部登记名排序后写到 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/manifest-names-before.txt` → 记条数 N1。
   - `python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py audit` → 预期退出码 0(登记=盘上、无丢失)。**本会话没跑 audit**(时间盒),执行前要跑。
   - 落一个时间标记 `touch /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/t0`,收尾用 `-newer` 数生产存盘里有没有新改的文件。
1. **留克隆**:`cd /Users/zhengbingjin/Project/Github/MYStudio/apps && MYSTUDIO_SMOKE_KEEP_CLONE=1 MYSTUDIO_SMOKE_APP_BIN=/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 npm run smoke:workflow:background:project`。预期:可能 EXIT=1(1201 这道门是红的,245s 超时),**红绿无所谓**,克隆照样留并带 `.mystudio-smoke-keep-clone` 标记;报告在 `apps/output/automation/background-workflow-project-report.json`。这一步会不会起引擎/占 GPU 我没查(1201 的冒烟日志里有 `/comfy/bridge/reference` 400 ×21155,说明画布腿跑了)。
2. **后台起装机版(不带 MYSTUDIO_SMOKE=1)**:`MYSTUDIO_SMOKE_BACKGROUND=1 "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室" --remote-debugging-port=9333 --user-data-dir=<克隆>`。预期:`curl -s http://127.0.0.1:9333/json/list` 有一个 page target;窗口不显示。**不启动引擎**(画布阶段页没有返回入口,README §五.3)。
3. **取令牌与身份**:`CDP_PORT=9333 node …/research/live-fire-1201/vg_cdp.mjs eval "await window.imageGenRuntime.localImageToken()"` → 令牌串(别落共享日志)。`curl -s -H "Authorization: Bearer <token>" http://127.0.0.1:17595/comfy/bridge/storyboards` → 读 `originProjectId` 和镜的 `episodeId`,后面 POST 必须逐字用它们。
4. **L1 基线**:`python3 -I` 读 `<克隆>/projects/_p/<pid>/store/studio-workflow/manifest.json`,按登记名找到含 S08(`h3-sb-chapter-001-008`)的分片,记 `outputVersion/h3DurationUs/h3AudioPolicy/audioMix/mediaRef/videoReview`;预期 S08 无 `videoReview`、无 S08 候选(1201 读数是 `outputVersion=23, videoReview=null`)。克隆的隔离依据:克隆 userData 里**没有** `project-locations.json`(记忆档配方第 2 条)→ 现查 `ls <克隆>/project-locations.json` 应为不存在。
5. **落两支候选(应用回写收件箱正门,1201 原样)**:
   `python3 -I -B …/research/live-fire-1201/vg_writeback.py <token> /Users/zhengbingjin/Project/IP/MA/three-artifacts/rootfix-1201/video-gate/candidates/b-s08-normal-seed42.mp4 h3-sb-chapter-001-008 chapter-001 <pid> <shotTarget>`(做废支同理)。预期各回 `200 {"accepted": true, "id": n}`;8 秒内 `video-candidates-shared-001-*.json` 出两条 `pending-review`、机检 passed 175/175;S08 在役五字段不变。载荷形状见 `vg_writeback.py:19-31`(`{videoB64, client, shotTarget, prompt, meta:{kind:"video", subfolder:"video/漫影/<episodeId>/<storyboardId>", policy, originProjectId}, ts}`;服务端校验 `server.py:1047-1060`:subfolder 必须四段、前两段 `video/漫影`)。`<shotTarget>` 取值 1201 脚本参数里是 storyboardId,照旧。
6. **通过提升(UI 真鼠标,1201 L5 同款)**:`CDP_PORT=9333 node vg_cdp.mjs clickeval '<按文本找「审片」按钮的表达式>'` → 弹窗里逐项勾 5 项(「通过提升」第 5 项勾上才亮)→ 点提升。预期:S08 `mediaRef.path` 切到候选文件、`outputVersion` 23→24、`videoReview={status:"approved", contentSha256:5e68b5c2…, candidateId:"h3-sb-chapter-001-008-2", videoPath:<新在役路径>, reviewedAt:<毫秒>}`(字段读数同 `l5-store-after-promote.txt`)。
7. **投一条普通编辑动作(L6 本体)**:
   `curl -s -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" http://127.0.0.1:17595/comfy/bridge/actions -d '{"kind":"set-audio-mix","note":"h3-sb-chapter-001-008|tts-stack","originProjectId":"<pid>","originEpisodeId":"chapter-001"}'` → 预期 `{"id":N,"kind":"set-audio-mix","duplicate":false}`。
   预期读数(≤5–10 秒):含 S08 的分片**换了名字**(内容哈希命名,按 manifest 登记名重新找),S08 `audioMix` 由 `mixed` 变 `tts-stack`;`<克隆>/logs/diagnostics/diagnostics-2026-12-02.jsonl` 有一行 `comfyAction.dispatch` 且 `kind=set-audio-mix`、**没有** `comfyAction.deferred`。
   然后再投一条 `note":"h3-sb-chapter-001-008|mixed"` 把值改回去(第二问「改回后记录还在吗」)。
8. **比对 videoReview 四字段**:步骤 7 前后各读一次分片,`status/contentSha256/videoPath/reviewedAt` 四个值应**逐字相同**(`reviewedAt` 毫秒数不变是关键,证明通用写手没重建记录)。
9. **控制台无红错**:必须在投动作**之前**挂钩(vg_cdp.mjs 没有挂 console 钩子的命令,要另写):页面里包一层 `console.error` + `window.onerror` + `unhandledrejection` 收进 `window.__consoleErrs`。预期:编辑后 `window.__consoleErrs.length === 0`,且全文不含「机检未完成」。这个挂钩做法本会话没验证过,是建议。
10. **生产库零写的「后」三读数**:①`shasum -a 256 …/manifest.json` = A1;②登记名集合对拍 = N1、diff 为空;③`store_snapshot_guard.py audit` 退出码 0;加一条 `find /Users/zhengbingjin/Project/IP/MA/store/studio-workflow -type f -newer …/t0 | wc -l` → 0。
11. **收尾**:`kill <主PID>` → 等 `lsof -nP -iTCP:17595 -sTCP:LISTEN` 空 → 克隆去留由运行主人定(配方第 7 条是删;删除属红线事项,我不替人决定)。收尾前再跑一次 audit。

说明:上面 1–11 全部是**待执行**;本会话只核了前提读数(见本节开头)与源码依据。

---

## 三、G:「断臂散修」正视图悬空引用

### G1 悬空引用的真身(一手)

- 文件:`/Users/zhengbingjin/Project/IP/MA/store/characters.json`(mtime Nov 29 07:49),`state.characters[]` 共 1159 行。
- 行:`id=char_1789369182124_g41cy9n`,`name=断臂散修`,`folderId=folder_1780296482372_f20pbiv`,`updatedAt=1795880978454`。
- `views`(数组,两项):
  1. `viewType=multiview` → `project-file://49dce4c1-64b1-42de-85c2-9f266698aec4/media/ai-image/角色设定图/1792069602758_25j442ag1i.png`,`generatedAt=1792069602758`
  2. `viewType=front` → `project-file://49dce4c1-64b1-42de-85c2-9f266698aec4/workflow-images/assets/character/char_1789369182124_g41cy9n-断臂散修-1791714019135.png`,`generatedAt=1791714037249`
- 盘上核实(python3 `os.path.exists`,项目根=`/Users/zhengbingjin/Project/IP/MA`):
  - front → `/Users/zhengbingjin/Project/IP/MA/workflow-images/assets/character/char_1789369182124_g41cy9n-断臂散修-1791714019135.png`:**不存在**。
  - multiview → `/Users/zhengbingjin/Project/IP/MA/media/ai-image/角色设定图/1792069602758_25j442ag1i.png`:**也不存在**(交接清单只提了 front,这是新查出的一条)。
  - 目录 `workflow-images/assets/character/` 在,但里面没有文件名含 `1789369182124` 或「断臂」的件。
- 素材库(`sqlite3 "file:/Users/zhengbingjin/Project/IP/MA/store/assets/assets.db?mode=ro"`):
  - 行 `5748c102-4065-43a8-a12c-3103d5ffff45`,type=role,name=断臂散修,`filePath=role/断臂散修/断臂散修;断臂_2026年10月11日.png`(→ `/Users/zhengbingjin/Project/IP/MA/store/assets/files/role/断臂散修/断臂散修;断臂_2026年10月11日.png`,**在**,1,578,960 字节;`images[]` 就这一张);`promptOverrides` 空;`tags` `[]`;`updatedAt=2026-11-21T18:05:16.284Z`。
  - 另有行 `d3ef38cb-12ab-4232-a3ea-43f36c9cba4d`「铁山·断臂散修」,无图。
- 两机/备份仓/外接盘「四处无副本」:本会话只核了 Mac 生产目录这一处,Windows、备份仓没查(见「没查动的」)。

### G2 提示词真源(一手)

- 素材库 `prompt` 列(62 字):「约四十岁的男性底层散修,面容蜡黄憔悴,左臂齐肘而断、断处缠着发黑血渍的白布,墨黑枯发凌乱束于脑后,着沾泥破损的灰褐粗布旧衣。」
- 骨架 `/Users/zhengbingjin/Project/IP/MA/store/assets/files/prompts/断臂散修.json`:schema_version 2,`tier=npc`,`body_base.主体词` 为**空**(注记「1122 分层令:NPC 档不写素体句」),`identity_source` 指向上面的主图;`provenance.db_prompt` 是 10-26 的旧稿(「断了左臂的底层散修…双眼赤红…草鞋」),与现行 `prompt` 列不同——按记忆档(三处逐字一致的规矩)这是**三处不一致**,补图前要先定哪份是准。

### G3 该走哪条产线(代码+记忆档推定;未出图)

- 「正视图」现在的归属:`apps/frontend/lib/studio/asset-image-kind.ts:23` 把 `_正视图_/_人物图_/_三视图_/_多视图_` 名都归「人物多视图」型节;记忆档 1122 锚源终局=「正视图(带装全身单姿)为正解」,设定卡守卫取 `latestKindImage(…, "人物多视图")`(`components/panels/assets/studio-asset-detail-actions.ts:1272-1284`)。
- 型档案:`apps/frontend/lib/studio/asset-type-shot.ts:101-108`「人物多视图」:`route:"i2i"`、`rgba:true`、16:9——**是图生图,必须给参考图**;参考图现成=素材库主图(在)。
- 型层真源:`apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json/qi21_bases.json` `types[4]`「人物多视图」:`aspect_ratio 16:9`、`megapixels 1.8`、`resolution_override [1824,1024]`、`rgba_default true`(透明底);型文是「共四幅:左头肩正面特写 + 右侧正/纯90度侧/背全身三视图」。注意:现役型文出的是**四幅设定图**,不是单张正立绘。
- 机器/引擎:按型出图走应用自己的本机服务 `127.0.0.1:17595` → 本机引擎(记忆档 1128:Mac 这条路 t2i 道具型每张约 10 秒;Mac 引擎没有的只是 H3 VAE,与出图无关)。所以=**Mac 的应用+Mac 引擎**;Windows 是副本库,不在这里出图。
- 「人物多视图」i2i 每张多久:**没量过**(记忆档只有道具 t2i 10 秒/张,和设定卡 B 线编辑步 169–175 秒/步这两个旁证,都不是这条路)。
- 验收门(代码):
  - 透明占比:`apps/backend/engines/image_engine/output_gate.py` 头注③——`alpha_zero_ratio > 0.30` 判为透明产物域,只判「全透空片」(`> 0.995` 判废)。所以人物多视图(透明底型)预期透明占比 > 0.30 且远不到 0.995;落库处理镜像还有长边帽 2048(记忆档)。
  - 分辨率:型层 1824×1024;超分策略 `apps/backend/comfyui/my_nodes/qi21_upscale_policy.py:15-23`:自动模式下「role 轨且型名≠道具」→ 放大开(人物多视图会走放大轨),放大倍率与终尺寸我没查。
  - 设定卡那条「透明≤1%」门是给不透明设定卡的(`asset-sheet-card-bline.ts:377-378`),**不适用**正视图。

### G4 候选图落点与人审

- 建议落 `/Users/zhengbingjin/Project/IP/MA/three-artifacts/duanbi-frontview-1202/`(现不存在,需新建;同级已有 `rootfix-1201/` 等先例)。出 4 张候选+一张带标注对照图,人审后只入一张,其余标「备选」(记忆档 1128 否图重做的做法)。
- 人审要看:①左臂齐肘而断、断处白布带发黑血渍、**空袖/断臂只在正确一侧**;②灰褐粗布旧衣沾泥破损;③面容蜡黄憔悴、墨黑枯发束于脑后;④四幅里脸、发型、服装、断臂位置一致;⑤透明底(无白底/棋盘格烘进像素);⑥分辨率对得上型层档。
- 提示词发车前先过仓内门禁 `_gongbi_gate.prompt_violations(t, is_subject=True)`(记忆档)。

### G5 过人审后写库的正路(查到的写入方)

悬空的是**角色库** `characters.json` 的 `views[front]`,不是素材库行图(那张在)。写 `views` 的只有应用自己的 zustand 动作 `addCharacterView`(`apps/frontend/stores/library/character-library-store.ts:311-322`,同型旧视图会被替换),调用方全是**应用自己的生成流程**:
- `components/panels/characters/character-generator.tsx:162-163`
- `components/panels/characters/generation-panel.tsx:381-384`
- `lib/studio/asset-generation-store-writers.ts:37-40`、`:303-304`(剧本资产生成流程,生成的图落 `workflow-images/assets/<assetType>/<file>`,`lib/studio/chapter-paths.ts:7,:54`)

也就是说:我没找到「把一张现成图登记为正视图」的应用接口(没穷尽搜,只见这三个生成入口)。所以两条路:
- **路 1(应用自己的生成流程重跑)**:走剧本资产生成/角色生成器让应用自己写 `views[front]`——但它会自己出图,不认人审过的候选图,而且旧文件名带时间戳,不一定补的是同一个引用。
- **路 2(受控离线窗口)**:应用退出后改 `characters.json` 的 `views[front].imageUrl` 指向新图(新图先由素材库接口入库拿到 `asset-file://` 地址,或落 `workflow-images/assets/character/` 后按 `project-file://` 登记过期)——`characters.json` 是 zustand persist 整份回写,**必须应用退出时写**;且 `store_snapshot_guard.py` 只管 `store/studio-workflow`,`characters.json`、`assets.db`、`files/prompts` 都不在快照与审计内(记忆档「快照守卫覆盖缺口」),要自己做「备份→原子写→校验」。
- 推荐:路 2,并把新图同时登记进素材库 `images[]`(按记忆档路 B:应用带调试口后台开,页面上下文调 `window.studioAssets.replaceImage/update`——用户在用机器时不要这条路)。两处都写完再做一次 Mac→Windows 受控推送(两机主从规矩)。

### G6 三道锁怎么做(规范出处:仓库 AGENTS.md「数据保护三道锁」+ 记忆档 1128)

1. 动手前:`store_snapshot_guard.py snapshot --label duanbi-frontview-1202` → 落外接盘 `/Volumes/郑冰津/MA/快照/`,**只留一份**(会把现有的 `20261202-095249-thumbnail-fix-postpackage` 换掉);盘不在=不许写。外接盘现挂着。
2. 写完再快照一次;`characters.json`/`assets.db` 另自备份到 `/Users/zhengbingjin/Project/IP/MA/backups/store/duanbi-frontview-1202/`(不在守卫覆盖内)。
3. 应用开回后再快照一次。
4. 收尾前 `store_snapshot_guard.py audit` 退出码 0;关键数据 `store_snapshot_guard.py lock <备份目录>` 留底(只对 APFS 卷上的备份件有效)。

---

## 四、现场只读核对(1202 10:1x)

| 项 | 命令 | 读数 |
| --- | --- | --- |
| Mac 漫影工作室 | `pgrep -fl "漫影工作室.app"`;`pgrep -x 漫影工作室`;`lsof -nP -iTCP:17595 -sTCP:LISTEN`;`pgrep -fl "ComfyUI\|comfyui"` | **没在跑**(四条全空;pgrep -x 退出码 1) |
| 外接盘 | `mount \| grep 郑冰津`;`ls /Volumes/郑冰津/MA/快照` | 挂载中(`/dev/disk6s3 … exfat`);快照目录下只有一份 `20261202-095249-thumbnail-fix-postpackage` |
| Windows 引擎 | `ssh -o BatchMode=yes zbj@192.168.0.101 "powershell … Get-CimInstance Win32_Process …"`(只读) | **在跑**:两个 python.exe 带命令行 `…/comfyui/ComfyUI/main.py --listen 0.0.0.0 --port 17000 …`(PID 41316=venv 的 python.exe;PID 44172=`D:\Python312\python.exe`);哪个是真正监听者没查;`image_gen.main` 无匹配 |

---

## 五、没查动的

1. Windows / 备份仓 / 外接盘快照三处有没有这张正视图的副本——没查(交接清单说四处无,未复核)。
2. 「人物多视图」i2i 的无界面请求体形状与每张耗时——记忆档只有 t2i 道具型的配方,i2i 没有实测依据。
3. 放大轨倍率与人物多视图的终尺寸。
4. `auto-bind-assets`(start() 到 :812 之间)、`keyframe-extract` 是否/如何写分镜。
5. 冒烟脚本留克隆这一跑会不会起引擎占 GPU。
6. 本会话没跑 `store_snapshot_guard.py audit`(只读,但不在本次清单内)。
7. 三个生成入口各自用哪条出图链、文件名规则(旧引用名 `char_<id>-<名>-<时间戳>.png` 的生成者没定位到)。
