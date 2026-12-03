# 第一章视频门检只读预核（2026-11-25 20:45）

本次只读预核承接 `AC10`，没有带 `--first-frames-approved`，没有启动 App、TTS、视频生成、打包、安装、生产写入或删除引擎文件。

## 命令与退出码

```text
python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --help
exit=0
python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --help
exit=0
python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 8
exit=1
python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --shot 8
exit=1
```

## 当前读数

- G1 首帧定稿：FAIL，仅因未提供 `--first-frames-approved`；机器核对 19/19 镜媒体引用均为图且文件在盘，`_v3-wip/*/_work` 与正典任务 `prd.md` 均超过30分钟无写入。
- G2 三查：PASS。S08 首帧为 `2048×1152`、16:9；目标台词时长7秒，H3目标 `7291688µs`；画布磁贴与 H3 首帧同名文件均在引擎输入目录清单中。
- G3 引擎与窗口：PASS。`/system_stats` 可达（ComfyUI 0.46.3），`/queue` 为 `running=0 pending=0`。
- G4 回收路径：PASS。S08 当前媒体引用仍为图，项目根和媒体目录均可写。
- 产物规格核对：`ch001_video_postcheck_1125.py --shot 8` exit 1，因 S08 `mediaRef.kind=image`；尚未发车，未产生可供 ffprobe 核对的视频。

## 结论

AC10 仍未完成，阻塞点已收窄为首帧人工确认；AC11、AC12、AC13 仍未执行。此报告只证明发车门的机器侧预检，不证明用户已确认首帧，也不证明真实 TTS、动态排演、成片或生产验收。

## 21:10 fresh recheck

`ch001_video_gate_1125.py --shot 8` 再跑 exit 1；G2/G3/G4 仍 PASS，G1 仍只缺 `--first-frames-approved`。`ch001_video_postcheck_1125.py --shot 8` 再跑 exit 1，当前 `mediaRef.kind=image`。门槛与媒体状态均未变化，未进行发车或生成。

## 22:01 fresh recheck

只读重跑当前门检与产物检查：

```text
python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 8  # exit=1
python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --shot 8  # exit=1
python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --all  # exit=1
```

G2/G3/G4 仍 PASS；G1 仍只缺 `--first-frames-approved`。S08 仍为 `mediaRef.kind=image`，全量检查为 `0/19` 通过、19 镜均未变视频。未启动 App、未发车、未生成视频、未删除副本。
