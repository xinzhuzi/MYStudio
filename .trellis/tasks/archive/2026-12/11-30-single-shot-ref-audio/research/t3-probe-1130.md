# T3.3 真实前端加载对拍(单镜件)读数(2026-12-01)

## 命令与投喂(原样)

```
cp "apps/backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/单镜.json" /tmp/t3-probe-case/ui-single-shot-factory.json
node apps/build/scripts/multiseg_ui_canvas_probe.mjs --dir /tmp/t3-probe-case
```

- 探针用法实读(multiseg_ui_canvas_probe.mjs:1-33):参数仅 `--origin`(默认 Win 引擎 http://192.168.0.101:17000)/`--dir`(case 目录,读 `ui-<名>.json`,可选 `api-<名>.json` 期望执行图);隔离口径=发车/写类接口硬拦、非 GET/跨源伪造 200、websocket 队列恒 0(脚本 :82-101),只读引擎前端与节点定义,零写入。
- 前提三查(实查):playwright 运行时在(~/.cache/codex-runtimes/.../playwright)、chromium_headless_shell-1248 在、Win 引擎已在跑(GET /system_stats 200,comfyui 0.46.3/前端 1.59.6;本工未起停引擎,只读)。
- 无 `api-single-shot-factory.json`(出厂旁路态的期望导出图无独立产出源,不造假)→ 探针按其自身分支只验「加载健康+导出 census」(脚本 :145 `expected = existsSync ? ... : null`)。

## 读数(canvas-probe-report.json;探针自身判定 [PASS])

- 图内节点 96 全载,`loaded: true`,`missingDefinitions: []`(96 类含 LoadAudio/MiniMaxH3NativeAudioLock 在真实前端全注册);页面错误 0;发车 0(拦截/伪造请求 8 条=隔离口径预期)。
- 导出 census:画布 mode 分布 {0:82, 4:14}(14=11 只出厂旁路+本役 3 只音频旁路件),mode-0 去 UI 件(Note)恰 **81**=探针 graphToPrompt 导出数 **81**——14 只旁路件全部不进导出、mode-0 全数在,逐只吻合。
- 控制台 error/warning 34 条:抽验均为前端环境噪声类(资源 404[拦截路由所致]、legacy queue 弃用告警、Three.js 重复导入、扩展禁用、graph accessed before initialization),无涉本役三节点;脚本自身判 [PASS]。
- 截图 2 张(single-shot-factory.node800-clipvision.png/node4100-finalsave.png,SHOT_NODES 中存在于单镜的 id);picked 里 9/101/103 为 null=App 专用件本就不在画布,预期。

## 覆盖面边界(如实)

- 本探针覆盖:①真实前端加载健康(缺定义/加载错/页面错误=零);②出厂态导出 census 逐只吻合(旁路件全剔除)。
- **不覆盖**:bypass passthrough 的逐口类型透传保真(需期望执行图+导出全文对拍;探针无期望图时不留导出全文,脚本 :147 `output: undefined`)。出厂态=现行为的依据现状两级:结构级=AudioLock 三出口与消费口同型透传(research/t3-canvas-surgery-1130.md ②);运行级=归 T5 引擎直投候选的旁证(出厂态直跑产线出片即旁证),本工不造假补认。
